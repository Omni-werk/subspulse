# SubsPulse — Multi-Currency Subscription Tracker

Multi-currency subscription tracker with passworded PDF & spreadsheet statement scanning (digital PDF + Linux Tesseract OCR), live FX conversion, renewal calendar & `.ics` reminders, backend OpenRouter (`deepseek/deepseek-chat`) parsing, Resend password reset emails, PostgreSQL persistence, daily scan rate limiting, and Docker support.

## Features
- **Multi-Currency + Live FX Conversion**: Store each subscription in its native currency (`USD`, `EUR`, `GBP`, `GHS`, `NGN`, `KES`, `ZAR`, `CAD`, `AUD`, `INR`, `JPY`, `AED`) while totals and charts convert automatically to your display currency.
- **Privacy-First Statement Scanner**: Upload `.pdf`, password-protected `.pdf`, `.xlsx`, `.xls`, or `.csv` statements. Statements and PDF passwords are processed in memory and immediately discarded (`qpdf-wasm` + `pdfjs-dist` + Linux Tesseract OCR fallback + backend OpenRouter parsing).
- **Abuse Protection & Hardening**: Rolling 24-hour statement scan limit (`DAILY_SCAN_LIMIT=1`), per-IP auth rate limiting, magic-byte file validation, `trust proxy`, strict production CORS, HTTP security headers, and hourly expired-session cleanup.
- **Auth & Password Reset (Resend)**: Email/password authentication with scrypt hashing, HTTP-only session cookies, account management, and password reset emails powered by [Resend](https://resend.com).
- **Renewals & Exports**: Interactive category filtering, monthly renewal calendar, `.ics` calendar reminders (3-day alerts), CSV export, bulk Pause/Resume/Delete, and Undo-on-Delete.

## Environment Variables

Copy `.env.example` to `.env` and configure:

| Variable | Required in Prod | Default | Description |
| --- | --- | --- | --- |
| `POSTGRES_PASSWORD` | Yes | `subspulse_dev_pass` | Strong password for PostgreSQL (`docker-compose.yml`) |
| `DATABASE_URL` | Local dev only | `postgres://subspulse:...` | Connection string when running Node outside Docker |
| `APP_URL` | Yes | `http://localhost:5173` | Public HTTPS URL (e.g. `https://subspulse.com`); used for password reset links & CORS |
| `CORS_ORIGIN` | No | — | Optional comma-separated extra allowed CORS origins |
| `COOKIE_SECURE` | Yes (`true`) | `true` in Docker | Ensures session cookies are only sent over HTTPS |
| `OPENROUTER_API_KEY` | Recommended | — | Backend OpenRouter key for AI statement parsing & categorization |
| `OPENROUTER_MODEL` | No | `deepseek/deepseek-chat` | OpenRouter model ID |
| `RESEND_API_KEY` | Recommended | — | [Resend](https://resend.com) API key for Forgot Password emails |
| `EMAIL_FROM` | Recommended | `SubsPulse <onboarding@resend.dev>` | Verified sender address on your domain (e.g. `SubsPulse <noreply@yourdomain.com>`) |
| `DAILY_SCAN_LIMIT` | No | `1` | Max statement uploads per user per rolling 24 hours |

## Production Deployment (Linux VPS + Domain HTTPS)

### 1. Set Up Resend (Password Reset Emails)
1. Create a free account at [resend.com](https://resend.com) (3,000 emails/month free).
2. Add your domain in **Resend → Domains** and add the DNS records (SPF/DKIM) to your domain registrar.
3. Once verified, create an API key in **Resend → API Keys** and set `RESEND_API_KEY` and `EMAIL_FROM=SubsPulse <noreply@yourdomain.com>` in `.env`.

### 2. Configure `.env` and Start Docker Compose
```bash
cp .env.example .env
# Edit .env with strong POSTGRES_PASSWORD, APP_URL=https://yourdomain.com,
# OPENROUTER_API_KEY, RESEND_API_KEY, and EMAIL_FROM

docker compose up -d --build
```
Verify the container is healthy:
```bash
curl http://localhost:5173/api/health
```
> **Firewall tip**: Only expose ports `80` and `443` publicly (keep ports `5173` and `5432` blocked on your VPS firewall / UFW so PostgreSQL and the raw app port aren't directly accessible from the internet).

### 3. Enable Automatic HTTPS on Your Domain

**Option A — Caddy (recommended, automatic Let's Encrypt TLS):**
```caddyfile
yourdomain.com {
    reverse_proxy localhost:5173
}
```
Caddy automatically provisions and renews TLS certificates and forwards `X-Forwarded-For` and `X-Forwarded-Proto` (used by SubsPulse's `trust proxy`, HSTS, and secure cookies).

**Option B — Nginx + Certbot:**
```nginx
server {
    listen 80;
    server_name yourdomain.com;

    location / {
        proxy_pass http://127.0.0.1:5173;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        client_max_body_size 25M;
    }
}
```
Then run `sudo certbot --nginx -d yourdomain.com`.

### 4. PostgreSQL Backups
Back up your database anytime (or schedule via cron):
```bash
docker exec subspulse-postgres pg_dump -U subspulse subspulse > subspulse_backup_$(date +%F).sql
```

## Local Development (Node + Docker Postgres)

```bash
docker compose up -d postgres
npm install
npm run build
npm start
```
In local development without `RESEND_API_KEY`, password reset links are printed directly to the server console.
