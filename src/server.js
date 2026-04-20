// =====================================================================
// KIT — Backend API (Express + Supabase + Resend)
// Endpoints:
//   GET  /healthz             — liveness probe
//   POST /api/inquiries       — contact form
//   POST /api/applications    — careers apply form
// =====================================================================

import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { createClient } from '@supabase/supabase-js';
import { Resend } from 'resend';
import { z } from 'zod';

// ---------- Config ----------
const {
  PORT = 8080,
  NODE_ENV = 'development',
  SUPABASE_URL,
  SUPABASE_SERVICE_KEY,
  RESEND_API_KEY,
  ALERT_EMAIL = 'careers@khushbindutechnologies.com',
  FROM_EMAIL  = 'noreply@khushbindutechnologies.com',
  ALLOWED_ORIGINS = 'http://localhost:5500,http://127.0.0.1:5500',
  IP_SALT = 'kit-default-salt-change-me',
  ADMIN_EMAIL,
  ADMIN_PASSWORD_HASH,
  JWT_SECRET,
  JWT_EXPIRES_IN = '8h'
} = process.env;

if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
  console.error('FATAL: SUPABASE_URL and SUPABASE_SERVICE_KEY are required.');
  process.exit(1);
}
const adminEnabled = !!(ADMIN_EMAIL && ADMIN_PASSWORD_HASH && JWT_SECRET);
if (!adminEnabled) {
  console.warn('Admin disabled (set ADMIN_EMAIL, ADMIN_PASSWORD_HASH, JWT_SECRET to enable).');
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false }
});
const resend = RESEND_API_KEY ? new Resend(RESEND_API_KEY) : null;
if (!resend) console.warn('Resend disabled (no RESEND_API_KEY). Submissions saved without email alerts.');

// ---------- App ----------
const app = express();
app.set('trust proxy', 1); // Render / proxies — needed for correct client IP
app.use(helmet());
// Larger limit so CV uploads (sent as base64 JSON) fit. CV itself capped at 4MB binary in schema.
app.use(express.json({ limit: '8mb' }));

const allowedOrigins = ALLOWED_ORIGINS.split(',').map(s => s.trim()).filter(Boolean);
const isDev = NODE_ENV !== 'production';
app.use(cors({
  origin: (origin, cb) => {
    if (!origin) return cb(null, true);
    if (allowedOrigins.includes(origin)) return cb(null, true);
    if (isDev && origin === 'null') return cb(null, true); // allow file:// in dev
    return cb(new Error('CORS blocked: ' + origin));
  },
  methods: ['POST', 'GET', 'OPTIONS']
}));

// 30 requests per 15 min per IP across submission endpoints
const submitLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'rate_limited' }
});

// ---------- Helpers ----------
function hashIp(req) {
  const ip = req.ip || req.headers['x-forwarded-for'] || '';
  return crypto.createHash('sha256').update(ip + ':' + IP_SALT).digest('hex').slice(0, 16);
}

async function sendMail({ subject, text, replyTo }) {
  if (!resend) return;
  try {
    await resend.emails.send({
      from: `KIT Website <${FROM_EMAIL}>`,
      to: ALERT_EMAIL,
      subject,
      text,
      reply_to: replyTo
    });
  } catch (e) {
    console.error('resend error:', e?.message || e);
  }
}

// Honeypot field name: "_gotcha"  (must be empty / absent)
const honeypot = z.string().max(0).optional();

const inquirySchema = z.object({
  topic:   z.string().max(120).optional().default(''),
  name:    z.string().min(2).max(120),
  email:   z.string().email().max(160),
  company: z.string().max(160).optional().default(''),
  phone:   z.string().max(40).optional().default(''),
  message: z.string().min(5).max(4000),
  consent: z.coerce.boolean().refine(v => v === true, { message: 'Consent required' }),
  _gotcha: honeypot
});

// CV upload limits
const CV_MAX_BYTES = 4 * 1024 * 1024; // 4MB binary
const CV_ALLOWED_MIME = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/rtf',
  'text/plain'
]);

const applicationSchema = z.object({
  role:           z.string().min(2).max(120),
  name:           z.string().min(2).max(120),
  email:          z.string().email().max(160),
  phone:          z.string().max(40).optional().default(''),
  linkedin:       z.string().max(300).optional().default(''),
  experience_yrs: z.coerce.number().min(0).max(60),
  current_ctc:    z.string().max(60).optional().default(''),
  expected_ctc:   z.string().max(60).optional().default(''),
  notice_period:  z.string().max(60).optional().default(''),
  location:       z.string().max(160).optional().default(''),
  skills:         z.string().min(2).max(4000),
  cover_note:     z.string().max(4000).optional().default(''),
  consent:        z.coerce.boolean().refine(v => v === true, { message: 'Consent required' }),
  cv_filename:    z.string().max(200).optional().default(''),
  cv_mime:        z.string().max(120).optional().default(''),
  cv_base64:      z.string().max(8 * 1024 * 1024).optional().default(''),
  _gotcha:        honeypot
});

// ---------- Routes ----------
app.get('/', (_req, res) => res.json({ name: 'kit-api', ok: true }));
app.get('/healthz', (_req, res) => res.json({ ok: true, ts: Date.now() }));

app.post('/api/inquiries', submitLimiter, async (req, res) => {
  const parsed = inquirySchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'invalid', details: parsed.error.flatten() });
  }
  const { _gotcha, ...row } = parsed.data;
  if (_gotcha) return res.json({ ok: true }); // silently drop bots

  const insert = {
    ...row,
    source: 'contact',
    user_agent: (req.headers['user-agent'] || '').slice(0, 400),
    ip_hash: hashIp(req)
  };

  const { error } = await supabase.from('inquiries').insert(insert);
  if (error) {
    console.error('inquiries insert error:', error);
    return res.status(500).json({ error: 'db' });
  }

  sendMail({
    subject: `New enquiry — ${insert.topic || 'General'} — ${insert.name}`,
    replyTo: insert.email,
    text:
      `Name:    ${insert.name}\n` +
      `Email:   ${insert.email}\n` +
      `Company: ${insert.company || '-'}\n` +
      `Phone:   ${insert.phone || '-'}\n` +
      `Topic:   ${insert.topic || '-'}\n` +
      `\nMessage:\n${insert.message}\n`
  });

  res.json({ ok: true });
});

app.post('/api/applications', submitLimiter, async (req, res) => {
  const parsed = applicationSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'invalid', details: parsed.error.flatten() });
  }
  const { _gotcha, ...row } = parsed.data;
  if (_gotcha) return res.json({ ok: true });

  // Validate CV (optional)
  let cv_size = null;
  if (row.cv_base64) {
    if (!row.cv_filename || !row.cv_mime) {
      return res.status(400).json({ error: 'invalid_cv' });
    }
    if (!CV_ALLOWED_MIME.has(row.cv_mime)) {
      return res.status(400).json({ error: 'cv_type_not_allowed' });
    }
    // base64 length to bytes (approx, ignoring padding)
    cv_size = Math.floor(row.cv_base64.length * 3 / 4);
    if (cv_size > CV_MAX_BYTES) {
      return res.status(413).json({ error: 'cv_too_large', max: CV_MAX_BYTES });
    }
  } else {
    row.cv_filename = null;
    row.cv_mime = null;
    row.cv_base64 = null;
  }

  const insert = {
    ...row,
    cv_size,
    user_agent: (req.headers['user-agent'] || '').slice(0, 400),
    ip_hash: hashIp(req)
  };

  const { error } = await supabase.from('applications').insert(insert);
  if (error) {
    console.error('applications insert error:', error);
    return res.status(500).json({ error: 'db' });
  }

  const lines = Object.entries(insert)
    .filter(([k]) => !['user_agent', 'ip_hash', 'cv_base64'].includes(k))
    .map(([k, v]) => `${k.padEnd(16)} ${v}`)
    .join('\n');

  sendMail({
    subject: `New application — ${insert.role} — ${insert.name}`,
    replyTo: insert.email,
    text: lines + '\n\nReply directly to this email to contact the applicant.'
  });

  res.json({ ok: true });
});

// =====================================================================
// Admin auth + dashboard endpoints
// =====================================================================
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'rate_limited' }
});

function requireAdmin(req, res, next) {
  if (!adminEnabled) return res.status(503).json({ error: 'admin_disabled' });
  const h = req.headers.authorization || '';
  // Accept token via Authorization header OR ?token= query (needed for direct file downloads via <a> tag).
  const token = h.startsWith('Bearer ') ? h.slice(7) : (req.query.token || null);
  if (!token) return res.status(401).json({ error: 'unauthorized' });
  try {
    req.admin = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    return res.status(401).json({ error: 'unauthorized' });
  }
}

const loginSchema = z.object({
  email:    z.string().email().max(160),
  password: z.string().min(1).max(200)
});

app.post('/api/admin/login', loginLimiter, async (req, res) => {
  if (!adminEnabled) return res.status(503).json({ error: 'admin_disabled' });
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'invalid' });

  const { email, password } = parsed.data;
  const emailOk = email.toLowerCase() === ADMIN_EMAIL.toLowerCase();
  // Always run bcrypt to keep timing constant whether or not the email matches.
  const pwOk = await bcrypt.compare(password, ADMIN_PASSWORD_HASH);
  if (!emailOk || !pwOk) return res.status(401).json({ error: 'invalid_credentials' });

  const token = jwt.sign({ sub: email, role: 'admin' }, JWT_SECRET, { expiresIn: JWT_EXPIRES_IN });
  res.json({ ok: true, token, email, expiresIn: JWT_EXPIRES_IN });
});

app.get('/api/admin/me', requireAdmin, (req, res) => res.json({ ok: true, email: req.admin.sub }));

app.get('/api/admin/stats', requireAdmin, async (_req, res) => {
  const [iq, ap] = await Promise.all([
    supabase.from('inquiries').select('*', { count: 'exact', head: true }),
    supabase.from('applications').select('*', { count: 'exact', head: true })
  ]);
  if (iq.error || ap.error) {
    console.error(iq.error || ap.error);
    return res.status(500).json({ error: 'db' });
  }
  res.json({ ok: true, inquiries: iq.count || 0, applications: ap.count || 0 });
});

function listHandler(table) {
  return async (req, res) => {
    const limit  = Math.min(parseInt(req.query.limit)  || 200, 1000);
    const offset = Math.max(parseInt(req.query.offset) || 0, 0);
    const search = (req.query.search || '').toString().trim().slice(0, 120);

    // Exclude bulky cv_base64 from list responses; admin downloads it separately.
    const cols = table === 'applications'
      ? 'id, role, name, email, phone, linkedin, experience_yrs, current_ctc, expected_ctc, notice_period, location, skills, cover_note, consent, cv_filename, cv_mime, cv_size, created_at'
      : '*';

    let q = supabase.from(table).select(cols, { count: 'exact' })
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (search) {
      const like = `%${search}%`;
      const cols = table === 'inquiries'
        ? `name.ilike.${like},email.ilike.${like},company.ilike.${like},message.ilike.${like}`
        : `name.ilike.${like},email.ilike.${like},role.ilike.${like},skills.ilike.${like}`;
      q = q.or(cols);
    }

    const { data, error, count } = await q;
    if (error) { console.error(error); return res.status(500).json({ error: 'db' }); }
    res.json({ ok: true, total: count || 0, limit, offset, rows: data || [] });
  };
}

app.get('/api/admin/inquiries',    requireAdmin, listHandler('inquiries'));
app.get('/api/admin/applications', requireAdmin, listHandler('applications'));

// Download CV for an application as the original file
app.get('/api/admin/applications/:id/cv', requireAdmin, async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!Number.isFinite(id)) return res.status(400).json({ error: 'invalid_id' });

  const { data, error } = await supabase.from('applications')
    .select('cv_filename, cv_mime, cv_base64')
    .eq('id', id).maybeSingle();

  if (error) { console.error(error); return res.status(500).json({ error: 'db' }); }
  if (!data || !data.cv_base64) return res.status(404).json({ error: 'not_found' });

  const buf = Buffer.from(data.cv_base64, 'base64');
  const fname = (data.cv_filename || `cv-${id}`).replace(/[^\w.\-]+/g, '_');
  res.setHeader('Content-Type', data.cv_mime || 'application/octet-stream');
  res.setHeader('Content-Disposition', `attachment; filename="${fname}"`);
  res.setHeader('Content-Length', buf.length);
  res.end(buf);
});

// 404
app.use((_req, res) => res.status(404).json({ error: 'not_found' }));

// Error handler
app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: 'server' });
});

app.listen(PORT, () => {
  console.log(`KIT API listening on :${PORT}  [${NODE_ENV}]`);
  console.log('Allowed origins:', allowedOrigins.join(', ') || '(none)');
});
