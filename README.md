# KIT API

Lightweight Express backend for the Khushbindu Technologies (KIT) website.
Persists contact-form inquiries and careers applications to Supabase Postgres
and sends an email alert to the team via Resend.

## Stack
- Node.js 20+ + Express 4
- Supabase (Postgres) — storage
- Resend — transactional email (optional)
- Zod — request validation
- Helmet / CORS / express-rate-limit — basic hardening
- Honeypot field (`_gotcha`) + IP hashing (no raw IPs stored)

## Endpoints
| Method | Path                  | Purpose                  |
| ------ | --------------------- | ------------------------ |
| GET    | `/healthz`            | liveness probe           |
| POST   | `/api/inquiries`      | contact form submissions |
| POST   | `/api/applications`   | careers form submissions |

## 1. Provision Supabase
1. Create a new Supabase project (free tier, region: Mumbai).
2. SQL Editor → paste & run `db/schema.sql`.
3. Settings → API → copy `Project URL` and the **`service_role`** key.

## 2. Configure local env
```bash
cp .env.example .env
# fill in SUPABASE_URL, SUPABASE_SERVICE_KEY, RESEND_API_KEY (optional), IP_SALT
```

## 3. Run locally
```bash
npm install
npm run dev          # http://localhost:8080
npm run test:smoke   # round-trip test (writes 2 rows to Supabase)
```

## 4. Deploy to Render
1. Push this folder to a GitHub repo (private is fine).
2. Render → **New → Web Service** → connect repo.
3. Settings:
   - Region: Singapore
   - Build command: `npm install`
   - Start command: `npm start`
   - Plan: Free
4. Environment tab → add every variable from `.env.example` (real values).
5. Deploy. Verify `https://<app>.onrender.com/healthz` returns `{"ok":true}`.

> ⚠️ Free tier sleeps after 15 min idle. Either upgrade to Starter ($7/mo)
> or use UptimeRobot (free, 5-min ping) to keep it warm.

## 5. Wire the website forms
Edit `careers/index.html` and `contact-us/index.html` and set:
```js
const KIT_API = 'https://kit-api.onrender.com';
```

## Viewing submissions
- Supabase → Table Editor → `inquiries` / `applications`
- ⋯ menu → Export as CSV
- Or build a small admin (Retool / Appsmith / Supabase Studio)

## Security notes
- `SUPABASE_SERVICE_KEY` lives only on the server. Never bundle into the website.
- RLS is enabled; anon/authenticated keys cannot read or write.
- Raw client IPs are never stored — only a salted SHA-256 prefix (16 chars).
- Rate limit: 30 requests / 15 min / IP per submission endpoint.
