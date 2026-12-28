# SubsPulse — Multi-Currency Subscription Tracker

Multi-currency subscription tracker with passworded PDF & spreadsheet statement scanning (digital PDF + Linux Tesseract OCR), live FX conversion, renewal calendar & `.ics` reminders, backend OpenRouter (`deepseek/deepseek-chat`) parsing, Resend password reset emails, PostgreSQL persistence, daily scan rate limiting, and Docker support.

## Features
- **Multi-Currency + Live FX Conversion**: Store each subscription in its native currency (`USD`, `EUR`, `GBP`, `GHS`, `NGN`, `KES`, `ZAR`, `CAD`, `AUD`, `INR`, `JPY`, `AED`) while totals and charts convert automatically to your display currency.
- **Privacy-First Statement Scanner**: Upload `.pdf`, password-protected `.pdf`, `.xlsx`, `.xls`, or `.csv` statements. Statements and PDF passwords are processed in memory and immediately discarded (`qpdf-wasm` + `pdfjs-dist` + Linux Tesseract OCR fallback + backend OpenRouter parsing).
- **Abuse Protection & Hardening**: Rolling 24-hour statement scan limit (`DAILY_SCAN_LIMIT=1`), per-IP auth rate limiting, magic-byte file validation, `trust proxy`, strict production CORS, HTTP security headers, and hourly expired-session cleanup.
- **Auth & Password Reset (Resend)**: Email/password authentication with scrypt hashing, HTTP-only session cookies, account management, and password reset emails powered by [Resend](https://resend.com).
- **Renewals & Exports**: Interactive category filtering, monthly renewal calendar, `.ics` calendar reminders (3-day alerts), CSV export, bulk Pause/Resume/Delete, and Undo-on-Delete.

## Production Deployment (Linux VPS + Domain HTTPS)

1. Configure `.env`:
```bash
cp .env.example .env
# Set strong POSTGRES_PASSWORD, APP_URL=https://yourdomain.com,
# OPENROUTER_API_KEY, RESEND_API_KEY, and EMAIL_FROM=SubsPulse <noreply@yourdomain.com>
```

2. Build and launch with Docker Compose:
```bash
docker compose up -d --build
```

3. Enable automatic HTTPS with Caddy (recommended reverse proxy on Linux):
```caddyfile
yourdomain.com {
    reverse_proxy localhost:5173
}
```
Caddy automatically provisions and renews Let's Encrypt TLS certificates and forwards `X-Forwarded-For` / `X-Forwarded-Proto` (which SubsPulse reads via `trust proxy`).

## Local Development (Node + Docker Postgres)

```bash
docker compose up -d postgres
npm install
npm run build
npm start
```
