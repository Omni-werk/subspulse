# SubsPulse — AI Multi-Currency Subscription Tracker

AI-powered multi-currency subscription tracker with passworded PDF & spreadsheet statement scanning, backend OpenRouter (DeepSeek) AI categorization, PostgreSQL persistence, user accounts, daily scan rate limiting, and Docker support.

## Features
- **Multi-Currency Support**: Choose your preferred display currency (`USD`, `EUR`, `GBP`, `GHS`, `NGN`, `KES`, `ZAR`, `CAD`, `AUD`, `INR`, `JPY`, `AED`) at sign-up or switch anytime from the header. Preferences are saved per user in PostgreSQL.
- **Zero-Friction AI Statement Scanner**: Upload any bank or card statement (`.pdf`, password-protected `.pdf`, `.xlsx`, `.xls`, `.csv`), unlock encrypted PDFs locally in memory (`qpdf-wasm`), extract multi-line text (`pdfjs-dist` + macOS Vision OCR fallback), and categorize via backend-managed **OpenRouter** (`deepseek/deepseek-chat` by default) — users never need to supply their own API key.
- **Abuse Protection (1 Scan / Day)**: Statement uploads are rate-limited per authenticated user (`DAILY_SCAN_LIMIT=1` per 24 hours, persisted in PostgreSQL). Failed PDF password attempts do not consume quota.
- **User Accounts & PostgreSQL**: Email/password sign-in and registration with scrypt password hashing and HTTP-only session cookies, plus an optional seeded demo account (`demo@subspulse.app` / `demo1234`).

## Quick Start (Docker Compose — Local or VPS)

```bash
cp .env.example .env
# Edit .env with your POSTGRES_PASSWORD, OPENROUTER_API_KEY, and optional OPENROUTER_MODEL
docker compose up -d --build
```

App runs at **http://localhost:5173** with PostgreSQL persisted in the `subspulse_pgdata` volume.

## Local Development (Node + Docker Postgres)

```bash
docker compose up -d postgres
npm install
npm run build
npm start
```
