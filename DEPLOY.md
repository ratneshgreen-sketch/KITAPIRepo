# KIT — Deployment Guide

End-to-end checklist for going live: backend (Render) + frontend (Hostinger) + database (Supabase).

---

## 1. Apply the latest DB schema

Open Supabase → **SQL Editor → New query** and paste:

```sql
alter table public.applications add column if not exists cv_filename text;
alter table public.applications add column if not exists cv_mime     text;
alter table public.applications add column if not exists cv_size     integer;
alter table public.applications add column if not exists cv_base64   text;
```

Click **Run**. Safe to re-run.

> The full schema lives in `kit-api/db/schema.sql`.

---

## 2. ⚠️ Security: rotate your Supabase service_role key

The previous key was pasted in a chat, so it must be rotated **before** going to production:

1. Supabase → **Project Settings → API**.
2. Beside `service_role` (secret), click **Reset service_role key**.
3. Copy the new key — you'll paste it into Render in step 4.

---

## 3. Push `kit-api` to GitHub

From inside the `kit-api` folder:

```powershell
cd "C:\MyData\Business\My Web Sites\KBIT\kit-api"
git init
git add .
git commit -m "Initial commit: KIT backend API"
# Create a NEW private repo on github.com first (e.g. KIT/kit-api), then:
git branch -M main
git remote add origin https://github.com/YOUR-USERNAME/kit-api.git
git push -u origin main
```

> `.env` is git-ignored — your secrets stay local.

---

## 4. Deploy to Render

### Option A — Blueprint (one-click)

1. Push the repo (step 3). It now contains `render.yaml`.
2. Go to https://dashboard.render.com → **New → Blueprint**.
3. Connect your GitHub repo.
4. Render creates the `kit-api` service. Open it → **Environment** → add the secrets:

   | Key                    | Value                                                                                |
   | ---------------------- | ------------------------------------------------------------------------------------ |
   | `SUPABASE_URL`         | `https://aomdbyjeebtumspfyjpz.supabase.co`                                           |
   | `SUPABASE_SERVICE_KEY` | (the **new** rotated key from step 2)                                                |
   | `IP_SALT`              | random 32+ char string, e.g. `-join ((1..32)\|%{'{0:x}' -f (Get-Random -Max 16)})`   |
   | `ADMIN_EMAIL`          | your admin email                                                                     |
   | `ADMIN_PASSWORD_HASH`  | output of `node scripts/hash-password.js "yourpw"`                                   |
   | `JWT_SECRET`           | random 64+ char hex string                                                           |
   | `JWT_EXPIRES_IN`       | `8h` (optional)                                                                      |

5. Click **Save & Deploy**. First build takes ~2 minutes.
6. Note your service URL (e.g. `https://kit-api.onrender.com`). The frontend already points here.

### Option B — Manual web service

If you skip the blueprint:
- **New → Web Service** → connect repo
- Root Directory: `kit-api` (if repo has more folders)
- Build Command: `npm install`
- Start Command: `npm start`
- Health Check Path: `/healthz`
- Add the same env vars as above.

### Verify

```powershell
curl https://kit-api.onrender.com/healthz
# {"ok":true,"ts":...}
```

> ⚠️ Render Free spins down after 15 min idle. First request after sleep takes ~30s. Upgrade to **Starter ($7/mo)** for always-on if needed.

---

## 5. Update frontend & deploy to Hostinger

### What changed

These pages now hit `https://kit-api.onrender.com` automatically when not on localhost:
- `careers/index.html` (now with CV upload)
- `contact-us/index.html`
- `admin/index.html`

If your Render URL is different, edit each file's `KIT_API` line, **or** add this once before any other script in each page:

```html
<script>window.KIT_API_URL = 'https://YOUR-RENDER-URL.onrender.com';</script>
```

### Upload to Hostinger

1. Hostinger control panel → **File Manager** → `public_html`.
2. Upload (or sync via FTP) the entire `www.KIT.com` folder contents:
   - `admin/`
   - `careers/`
   - `contact-us/`
   - `Robots.txt` (now blocks `/admin/`)
   - any other changed pages
3. Visit:
   - https://www.khushbindutechnologies.com/careers/ → submit a test application with a CV
   - https://www.khushbindutechnologies.com/admin/ → log in, verify the row + CV download

---

## 6. Smoke test the live system

```powershell
# 1. Health
curl https://kit-api.onrender.com/healthz

# 2. Login
$body = '{"email":"YOUR_EMAIL","password":"YOUR_PW"}'
$r = Invoke-RestMethod https://kit-api.onrender.com/api/admin/login -Method POST -ContentType application/json -Body $body
$token = $r.token

# 3. Stats
Invoke-RestMethod https://kit-api.onrender.com/api/admin/stats -Headers @{Authorization="Bearer $token"}
```

---

## 7. Optional: enable email alerts later

When ready, sign up at https://resend.com (3,000 free emails/mo), verify your domain, then in Render add:

```
RESEND_API_KEY=re_xxxxxxxxx
ALERT_EMAIL=careers@khushbindutechnologies.com
FROM_EMAIL=noreply@khushbindutechnologies.com
```

The API will start sending alerts automatically.

---

## Troubleshooting

| Symptom                                          | Likely cause / fix                                                                                                          |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| Login: "Login failed. Check the API URL"         | Browser console will show CORS / network. Check `ALLOWED_ORIGINS` includes your domain (no trailing slash).                 |
| Login: "invalid_credentials"                     | Wrong email or hash. Re-run `node scripts/hash-password.js "..."` and update Render env var. Then **Manual Deploy → Clear**. |
| `applications insert error: ... cv_base64`       | You skipped step 1 (DB schema).                                                                                             |
| First request takes 30s                          | Render Free cold start. Upgrade to Starter or hit /healthz on a cron.                                                       |
| Admin CV download opens "unauthorized" JSON      | JWT expired. Log out and log in again.                                                                                      |
