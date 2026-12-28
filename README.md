# CediPulse — Subscription Tracker (GHS)

AI-powered Ghanaian Cedi (`GH₵`) subscription tracker with passworded PDF & spreadsheet statement scanning, OpenRouter AI categorization, PostgreSQL persistence, and Docker support.

## Features
- **Statement Scanner**: Upload any bank or MoMo statement (`.pdf`, password-protected `.pdf`, `.xlsx`, `.xls`, `.csv`), unlock encrypted PDFs locally in memory (`qpdf-wasm`), extract multi-line text locally (`pdfjs-dist` + macOS Vision OCR fallback), and optionally enrich via **OpenRouter**.
- **PostgreSQL + Simple Login**: Email/password authentication with scrypt password hashing and HTTP-only session cookies; subscriptions and scan history stored in PostgreSQL.
- **Ghanaian & Global Brand Logos**: Automatic icons for MTN, Telecel, AirtelTigo, Zenith Bank, GCB, Stanbic, Ecobank, DSTV, Netflix, YouTube Premium, ChatGPT/OpenAI, Spotify, Apple, and more.

## Quick Start (Docker Compose — Local or VPS)

```bash
cp .env.example .env
# Edit .env with your POSTGRES_PASSWORD and optional OPENROUTER_API_KEY
docker compose up -d --build
```

App runs at **http://localhost:5173** with PostgreSQL persisted in the `cedipulse_pgdata` volume.

## Local Development (Node + Docker Postgres)

```bash
docker compose up -d postgres
npm install
npm run build
npm start
```
