import pg from 'pg';

const { Pool } = pg;

const DEFAULT_DATABASE_URL = 'postgres://cedipulse:cedipulse_dev_pass@localhost:5432/cedipulse';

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
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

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
  `);
}

export function mapSubRow(row) {
  return {
    id: row.id,
    name: row.name,
    amount: Number(row.amount),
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
