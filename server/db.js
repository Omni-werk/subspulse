import pg from 'pg';

const { Pool } = pg;

const DEFAULT_DATABASE_URL = 'postgres://subspulse:subspulse_dev_pass@localhost:5432/subspulse';

export const SUPPORTED_CURRENCIES = new Set([
  'USD',
  'EUR',
  'GBP',
  'GHS',
  'NGN',
  'KES',
  'ZAR',
  'CAD',
  'AUD',
  'INR',
  'JPY',
  'AED',
]);

export function normalizeCurrency(code) {
  const upper = String(code || 'USD').trim().toUpperCase();
  return SUPPORTED_CURRENCIES.has(upper) ? upper : 'USD';
}

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL || DEFAULT_DATABASE_URL,
});

export async function initDb() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      email TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      currency TEXT NOT NULL DEFAULT 'USD',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    ALTER TABLE users ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'USD';

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);

    CREATE TABLE IF NOT EXISTS subscriptions (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      amount NUMERIC(12, 2) NOT NULL,
      currency TEXT NOT NULL DEFAULT 'USD',
      cadence TEXT NOT NULL DEFAULT 'monthly',
      category TEXT NOT NULL DEFAULT 'Other',
      next_billing_date TEXT,
      last_charged_date TEXT,
      status TEXT NOT NULL DEFAULT 'active',
      notes TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT 'manual',
      confidence INTEGER,
      occurrences_count INTEGER,
      evidence JSONB NOT NULL DEFAULT '[]'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'USD';

    CREATE INDEX IF NOT EXISTS idx_subscriptions_user_id ON subscriptions(user_id);

    CREATE TABLE IF NOT EXISTS scan_history (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      bank_name TEXT NOT NULL,
      period_start TEXT,
      period_end TEXT,
      months_covered INTEGER NOT NULL DEFAULT 1,
      scanned_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_scan_history_user_id ON scan_history(user_id);

    CREATE TABLE IF NOT EXISTS statement_scans (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      filename TEXT NOT NULL,
      scanned_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_statement_scans_user_time ON statement_scans(user_id, scanned_at DESC);

    CREATE TABLE IF NOT EXISTS password_reset_tokens (
      token_hash TEXT PRIMARY KEY,
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_user ON password_reset_tokens(user_id);
  `);
}

export function mapSubRow(row) {
  return {
    id: row.id,
    name: row.name,
    amount: Number(row.amount),
    currency: normalizeCurrency(row.currency),
    cadence: row.cadence,
    category: row.category,
    nextBillingDate: row.next_billing_date || '',
    lastChargedDate: row.last_charged_date || '',
    status: row.status,
    notes: row.notes || '',
    source: row.source || 'manual',
    confidence: row.confidence,
    occurrencesCount: row.occurrences_count,
    evidence: Array.isArray(row.evidence) ? row.evidence : [],
  };
}
