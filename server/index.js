import 'dotenv/config';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import multer from 'multer';
import { pool, initDb, mapSubRow, normalizeCurrency } from './db.js';
import {
  SESSION_COOKIE,
  hashPassword,
  verifyPassword,
  seedDemoUser,
  pruneExpiredSessions,
  createPasswordResetToken,
  consumePasswordResetToken,
  createSession,
  setSessionCookie,
  clearSessionCookie,
  getUserFromRequest,
  requireAuth,
} from './auth.js';
import { sendPasswordResetEmail } from './email.js';
import { getFxRates } from './fx.js';
import { analyzeStatementTwoStage, getSampleStatementCSV } from './parser.js';
import { ensureUnlockedPdf, PdfPasswordError } from './pdfUnlock.js';
import { DEFAULT_OPENROUTER_MODEL } from './openrouter.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(__dirname, '../dist');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

const PORT = process.env.PORT || 5173;
const DAILY_SCAN_LIMIT = Math.max(1, parseInt(process.env.DAILY_SCAN_LIMIT || '1', 10) || 1);

// --- Sliding-window in-memory rate limiter for auth endpoints ---
const AUTH_WINDOW_MS = 15 * 60 * 1000;
const AUTH_MAX_ATTEMPTS = parseInt(process.env.AUTH_RATE_LIMIT || '25', 10) || 25;
const authAttemptsByIp = new Map();

function authRateLimit(req, res, next) {
  const ip = req.ip || req.socket?.remoteAddress || 'unknown';
  const now = Date.now();
  const timestamps = (authAttemptsByIp.get(ip) || []).filter((t) => now - t < AUTH_WINDOW_MS);

  if (timestamps.length >= AUTH_MAX_ATTEMPTS) {
    const retryAfterSec = Math.ceil((AUTH_WINDOW_MS - (now - timestamps[0])) / 1000);
    res.setHeader('Retry-After', String(retryAfterSec));
    return res.status(429).json({
      error: `Too many authentication attempts. Please try again in ${Math.ceil(retryAfterSec / 60)} minute(s).`,
    });
  }

  timestamps.push(now);
  authAttemptsByIp.set(ip, timestamps);
  next();
}

// Periodically prune auth rate limit map
setInterval(() => {
  const now = Date.now();
  for (const [ip, list] of authAttemptsByIp.entries()) {
    const fresh = list.filter((t) => now - t < AUTH_WINDOW_MS);
    if (fresh.length === 0) authAttemptsByIp.delete(ip);
    else authAttemptsByIp.set(ip, fresh);
  }
}, 10 * 60 * 1000).unref();

// --- Magic-byte upload validation ---
function validateUploadMagicBytes(buffer, isPdf, originalname) {
  if (!buffer || buffer.length < 4) {
    return 'Uploaded file is empty or corrupted.';
  }

  if (isPdf) {
    // PDF files start with "%PDF-" (allowing leading BOM/whitespace within first 1024 bytes per PDF spec)
    const head = buffer.subarray(0, Math.min(1024, buffer.length)).toString('latin1');
    if (!head.includes('%PDF-')) {
      return 'File does not appear to be a valid PDF document.';
    }
    return null;
  }

  const ext = (originalname.split('.').pop() || '').toLowerCase();
  if (ext === 'xlsx' || ext === 'ods') {
    const isZip =
      buffer[0] === 0x50 && buffer[1] === 0x4b && (buffer[2] === 0x03 || buffer[2] === 0x05);
    if (!isZip) {
      return `File does not appear to be a valid .${ext.toUpperCase()} archive.`;
    }
    return null;
  }

  if (ext === 'xls') {
    const isOle2 =
      buffer[0] === 0xd0 && buffer[1] === 0xcf && buffer[2] === 0x11 && buffer[3] === 0xe0;
    const isText = !buffer.subarray(0, Math.min(1024, buffer.length)).includes(0x00);
    if (!isOle2 && !isText) {
      return 'File does not appear to be a valid Excel spreadsheet.';
    }
    return null;
  }

  // CSV: reject binary files containing null bytes
  if (buffer.subarray(0, Math.min(2048, buffer.length)).includes(0x00)) {
    return 'CSV file contains invalid binary data.';
  }
  return null;
}

// --- Quota & Alert Helpers ---
async function getScanQuota(userId) {
  const { rows } = await pool.query(
    `SELECT scanned_at
     FROM statement_scans
     WHERE user_id = $1 AND scanned_at > NOW() - INTERVAL '24 hours'
     ORDER BY scanned_at ASC`,
    [userId]
  );
  const used = rows.length;
  const remaining = Math.max(0, DAILY_SCAN_LIMIT - used);
  const nextAvailableAt =
    remaining === 0 && rows[0]?.scanned_at
      ? new Date(new Date(rows[0].scanned_at).getTime() + 24 * 60 * 60 * 1000).toISOString()
      : null;

  return {
    limit: DAILY_SCAN_LIMIT,
    used,
    remaining,
    nextAvailableAt,
  };
}

function normalizeNameKey(name = '') {
  return String(name).trim().toLowerCase().replace(/[^a-z0-9]/g, '');
}

async function annotateCandidatesWithAlerts(candidates, userId, fallbackCurrency) {
  const { rows } = await pool.query(
    'SELECT id, name, amount, currency, status FROM subscriptions WHERE user_id = $1',
    [userId]
  );
  const existingByKey = new Map();
  for (const r of rows) {
    const key = normalizeNameKey(r.name);
    if (key && !existingByKey.has(key)) {
      existingByKey.set(key, {
        id: r.id,
        name: r.name,
        amount: Number(r.amount),
        currency: normalizeCurrency(r.currency),
        status: r.status,
      });
    }
  }

  const seenInBatch = new Map();

  return (candidates || []).map((c) => {
    const key = normalizeNameKey(c.name);
    const curr = normalizeCurrency(c.currency || fallbackCurrency);
    const existing = key ? existingByKey.get(key) : null;
    const batchCount = (seenInBatch.get(key) || 0) + 1;
    if (key) seenInBatch.set(key, batchCount);

    let priceChange = null;
    let isDuplicate = batchCount > 1;
    let existingMatch = null;

    if (existing) {
      existingMatch = {
        id: existing.id,
        name: existing.name,
        amount: existing.amount,
        currency: existing.currency,
      };
      if (existing.currency === curr && existing.amount > 0) {
        const diff = Math.round((Number(c.amount) - existing.amount) * 100) / 100;
        const pctChange = Math.round((diff / existing.amount) * 100);
        if (Math.abs(pctChange) >= 2 && Math.abs(diff) >= 0.05) {
          priceChange = {
            previousAmount: existing.amount,
            newAmount: Number(c.amount),
            currency: curr,
            diff,
            pctChange,
          };
        }
      }
    }

    return {
      ...c,
      currency: curr,
      priceChange,
      isDuplicate,
      existingMatch,
    };
  });
}

// --- CSV & ICS Export Helpers ---
function csvEscape(val) {
  const s = String(val ?? '');
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function formatIcsDate(isoDate) {
  return String(isoDate || '').replace(/-/g, '');
}

function nextDayIcsDate(isoDate) {
  const d = new Date(`${isoDate}T00:00:00Z`);
  if (isNaN(d)) return formatIcsDate(isoDate);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10).replace(/-/g, '');
}

function icsEscape(val) {
  return String(val ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\n/g, '\\n');
}

function cadenceToRrule(cadence) {
  switch (cadence) {
    case 'weekly':
      return 'FREQ=WEEKLY';
    case 'quarterly':
      return 'FREQ=MONTHLY;INTERVAL=3';
    case 'annual':
      return 'FREQ=YEARLY';
    case 'monthly':
    default:
      return 'FREQ=MONTHLY';
  }
}

function buildAllowedOrigins() {
  const origins = new Set();
  const add = (raw) => {
    if (!raw) return;
    try {
      origins.add(new URL(raw.trim()).origin);
    } catch {}
  };
  add(process.env.APP_URL);
  for (const part of String(process.env.CORS_ORIGIN || '').split(',')) {
    add(part);
  }
  if (process.env.NODE_ENV !== 'production') {
    origins.add('http://localhost:5173');
    origins.add('http://127.0.0.1:5173');
    origins.add(`http://localhost:${PORT}`);
    origins.add(`http://127.0.0.1:${PORT}`);
  }
  return origins;
}

const allowedOrigins = buildAllowedOrigins();

// Security headers
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
});

app.use(
  cors({
    origin(origin, callback) {
      // Allow same-origin / server-to-server requests (no Origin header)
      if (!origin) return callback(null, true);
      if (allowedOrigins.has(origin)) return callback(null, true);
      return callback(null, false);
    },
    credentials: true,
  })
);
app.use(cookieParser());
app.use(express.json());

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 },
});

// --- Health & FX Rates ---
app.get('/api/health', async (_req, res) => {
  let dbConnected = false;
  try {
    await pool.query('SELECT 1');
    dbConnected = true;
  } catch {}
  res.json({
    ok: dbConnected,
    dbConnected,
    aiEnabled: Boolean(process.env.OPENROUTER_API_KEY),
    dailyScanLimit: DAILY_SCAN_LIMIT,
  });
});

app.get('/api/fx-rates', async (_req, res) => {
  const fx = await getFxRates();
  res.json(fx);
});

// --- Auth Routes ---
app.post('/api/auth/register', authRateLimit, async (req, res) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const name = String(req.body?.name || '').trim();
    const password = String(req.body?.password || '');
    const currency = normalizeCurrency(req.body?.currency);

    if (!email || !email.includes('@')) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (!name) {
      return res.status(400).json({ error: 'Please enter your name.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    }

    const passwordHash = hashPassword(password);
    const { rows } = await pool.query(
      'INSERT INTO users (email, name, password_hash, currency) VALUES ($1, $2, $3, $4) RETURNING id, email, name, currency',
      [email, name, passwordHash, currency]
    );
    const user = rows[0];
    const { token, expiresAt } = await createSession(user.id);
    setSessionCookie(res, token, expiresAt);

    return res.status(201).json({ user });
  } catch (err) {
    if (err?.code === '23505') {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }
    console.error('Register error:', err);
    return res.status(500).json({ error: 'Could not create account.' });
  }
});

app.post('/api/auth/login', authRateLimit, async (req, res) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    const { rows } = await pool.query(
      'SELECT id, email, name, currency, password_hash FROM users WHERE email = $1',
      [email]
    );
    const user = rows[0];
    if (!user || !verifyPassword(password, user.password_hash)) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const { token, expiresAt } = await createSession(user.id);
    setSessionCookie(res, token, expiresAt);

    return res.json({
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        currency: normalizeCurrency(user.currency),
      },
    });
  } catch (err) {
    console.error('Login error:', err);
    return res.status(500).json({ error: 'Login failed.' });
  }
});

app.post('/api/auth/logout', async (req, res) => {
  try {
    const token = req.cookies?.[SESSION_COOKIE];
    if (token) {
      await pool.query('DELETE FROM sessions WHERE token = $1', [token]);
    }
    clearSessionCookie(res);
    return res.json({ ok: true });
  } catch (err) {
    console.error('Logout error:', err);
    clearSessionCookie(res);
    return res.json({ ok: true });
  }
});

app.get('/api/auth/me', async (req, res) => {
  try {
    const user = await getUserFromRequest(req);
    if (!user) return res.status(401).json({ user: null });
    return res.json({
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        currency: normalizeCurrency(user.currency),
      },
    });
  } catch (err) {
    console.error('Auth me error:', err);
    return res.status(500).json({ error: 'Failed to check session.' });
  }
});

app.post('/api/auth/forgot-password', authRateLimit, async (req, res) => {
  const genericMsg = 'If an account exists for that email, a password reset link has been sent.';
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!email || !email.includes('@')) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }

    const { rows } = await pool.query('SELECT id, email, name FROM users WHERE email = $1', [
      email,
    ]);
    const user = rows[0];
    if (user) {
      const { rawToken } = await createPasswordResetToken(user.id);
      const baseUrl = (
        process.env.APP_URL ||
        `${req.protocol}://${req.get('host')}`
      ).replace(/\/+$/, '');
      const resetUrl = `${baseUrl}/?resetToken=${encodeURIComponent(rawToken)}`;

      try {
        await sendPasswordResetEmail({ to: user.email, name: user.name, resetUrl });
      } catch (mailErr) {
        console.error('Password reset email error:', mailErr);
      }
    }

    return res.json({ ok: true, message: genericMsg });
  } catch (err) {
    console.error('Forgot password error:', err);
    return res.status(500).json({ error: 'Could not process password reset request.' });
  }
});

app.post('/api/auth/reset-password', authRateLimit, async (req, res) => {
  try {
    const token = String(req.body?.token || '').trim();
    const password = String(req.body?.password || '');

    if (!token) {
      return res.status(400).json({ error: 'Reset token is missing.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'New password must be at least 6 characters.' });
    }

    const userId = await consumePasswordResetToken(token);
    if (!userId) {
      return res.status(400).json({ error: 'This reset link is invalid or has expired.' });
    }

    const passwordHash = hashPassword(password);
    await pool.query('UPDATE users SET password_hash = $1 WHERE id = $2', [passwordHash, userId]);
    // Invalidate all existing sessions after password reset
    await pool.query('DELETE FROM sessions WHERE user_id = $1', [userId]);

    const { rows } = await pool.query(
      'SELECT id, email, name, currency FROM users WHERE id = $1',
      [userId]
    );
    const user = rows[0];
    if (user) {
      const { token: sessionToken, expiresAt } = await createSession(user.id);
      setSessionCookie(res, sessionToken, expiresAt);
      return res.json({
        ok: true,
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          currency: normalizeCurrency(user.currency),
        },
      });
    }

    return res.json({ ok: true });
  } catch (err) {
    console.error('Reset password error:', err);
    return res.status(500).json({ error: 'Could not reset password.' });
  }
});

// --- Account & Profile Management ---
app.patch('/api/user/currency', requireAuth, async (req, res) => {
  try {
    const currency = normalizeCurrency(req.body?.currency);
    const { rows } = await pool.query(
      'UPDATE users SET currency = $1 WHERE id = $2 RETURNING id, email, name, currency',
      [currency, req.user.id]
    );
    return res.json({ currency, user: rows[0] });
  } catch (err) {
    console.error('Update currency error:', err);
    return res.status(500).json({ error: 'Failed to update currency preference.' });
  }
});

app.patch('/api/user/profile', requireAuth, async (req, res) => {
  try {
    const sets = [];
    const values = [];
    let idx = 1;

    if (req.body?.name !== undefined) {
      const cleanName = String(req.body.name).trim();
      if (!cleanName) {
        return res.status(400).json({ error: 'Name cannot be empty.' });
      }
      sets.push(`name = $${idx++}`);
      values.push(cleanName);
    }
    if (req.body?.currency !== undefined) {
      sets.push(`currency = $${idx++}`);
      values.push(normalizeCurrency(req.body.currency));
    }

    if (sets.length === 0) {
      return res.status(400).json({ error: 'No profile fields provided.' });
    }

    values.push(req.user.id);
    const { rows } = await pool.query(
      `UPDATE users SET ${sets.join(', ')} WHERE id = $${idx} RETURNING id, email, name, currency`,
      values
    );
    return res.json({ user: rows[0] });
  } catch (err) {
    console.error('Update profile error:', err);
    return res.status(500).json({ error: 'Failed to update profile.' });
  }
});

app.post('/api/user/password', requireAuth, async (req, res) => {
  try {
    const currentPassword = String(req.body?.currentPassword || '');
    const newPassword = String(req.body?.newPassword || '');

    if (newPassword.length < 6) {
      return res.status(400).json({ error: 'New password must be at least 6 characters.' });
    }

    const { rows } = await pool.query('SELECT password_hash FROM users WHERE id = $1', [
      req.user.id,
    ]);
    if (!rows[0] || !verifyPassword(currentPassword, rows[0].password_hash)) {
      return res.status(401).json({ error: 'Current password is incorrect.' });
    }

    const nextHash = hashPassword(newPassword);
    await pool.query('UPDATE users SET password_hash = $1 WHERE id = $2', [nextHash, req.user.id]);

    // Revoke other active sessions while keeping the current one
    const currentToken = req.cookies?.[SESSION_COOKIE];
    if (currentToken) {
      await pool.query('DELETE FROM sessions WHERE user_id = $1 AND token <> $2', [
        req.user.id,
        currentToken,
      ]);
    }

    return res.json({ ok: true });
  } catch (err) {
    console.error('Change password error:', err);
    return res.status(500).json({ error: 'Failed to update password.' });
  }
});

app.delete('/api/user/account', requireAuth, async (req, res) => {
  try {
    const password = String(req.body?.password || '');
    const { rows } = await pool.query('SELECT password_hash FROM users WHERE id = $1', [
      req.user.id,
    ]);
    if (!rows[0] || !verifyPassword(password, rows[0].password_hash)) {
      return res.status(401).json({ error: 'Password is incorrect.' });
    }

    await pool.query('DELETE FROM users WHERE id = $1', [req.user.id]);
    clearSessionCookie(res);
    return res.json({ ok: true });
  } catch (err) {
    console.error('Delete account error:', err);
    return res.status(500).json({ error: 'Failed to delete account.' });
  }
});

app.get('/api/scan-quota', requireAuth, async (req, res) => {
  try {
    const scanQuota = await getScanQuota(req.user.id);
    return res.json({ scanQuota });
  } catch (err) {
    console.error('Scan quota error:', err);
    return res.status(500).json({ error: 'Failed to check scan quota.' });
  }
});

// --- Subscriptions CRUD & Exports ---
app.get('/api/subscriptions', requireAuth, async (req, res) => {
  try {
    const [subsRes, scanRes, scanQuota] = await Promise.all([
      pool.query('SELECT * FROM subscriptions WHERE user_id = $1 ORDER BY created_at DESC', [
        req.user.id,
      ]),
      pool.query(
        'SELECT bank_name, period_start, period_end, months_covered, scanned_at FROM scan_history WHERE user_id = $1 ORDER BY scanned_at DESC LIMIT 1',
        [req.user.id]
      ),
      getScanQuota(req.user.id),
    ]);

    const lastScan = scanRes.rows[0]
      ? {
          bankName: scanRes.rows[0].bank_name,
          start: scanRes.rows[0].period_start,
          end: scanRes.rows[0].period_end,
          monthsCovered: scanRes.rows[0].months_covered,
          scannedAt: scanRes.rows[0].scanned_at,
        }
      : null;

    return res.json({
      subscriptions: subsRes.rows.map(mapSubRow),
      lastScanMeta: lastScan,
      scanQuota,
    });
  } catch (err) {
    console.error('Get subscriptions error:', err);
    return res.status(500).json({ error: 'Failed to load subscriptions.' });
  }
});

app.get('/api/subscriptions/export.csv', requireAuth, async (req, res) => {
  try {
    const { rows } = await pool.query(
      'SELECT * FROM subscriptions WHERE user_id = $1 ORDER BY created_at DESC',
      [req.user.id]
    );
    const header = [
      'Name',
      'Amount',
      'Currency',
      'Cadence',
      'Category',
      'Status',
      'Next Billing Date',
      'Last Charged Date',
      'Notes',
    ].join(',');
    const lines = rows.map((r) =>
      [
        csvEscape(r.name),
        Number(r.amount).toFixed(2),
        normalizeCurrency(r.currency),
        csvEscape(r.cadence),
        csvEscape(r.category),
        csvEscape(r.status),
        csvEscape(r.next_billing_date || ''),
        csvEscape(r.last_charged_date || ''),
        csvEscape(r.notes || ''),
      ].join(',')
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="subspulse-subscriptions.csv"');
    return res.send([header, ...lines].join('\n'));
  } catch (err) {
    console.error('Export CSV error:', err);
    return res.status(500).json({ error: 'Failed to export CSV.' });
  }
});

app.get('/api/subscriptions/calendar.ics', requireAuth, async (req, res) => {
  try {
    const { rows } = await pool.query(
      "SELECT * FROM subscriptions WHERE user_id = $1 AND status <> 'paused' ORDER BY next_billing_date ASC",
      [req.user.id]
    );
    const dtstamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
    const events = rows
      .filter((r) => r.next_billing_date && /^\d{4}-\d{2}-\d{2}$/.test(r.next_billing_date))
      .map((r) => {
        const curr = normalizeCurrency(r.currency);
        const start = formatIcsDate(r.next_billing_date);
        const end = nextDayIcsDate(r.next_billing_date);
        const summary = icsEscape(`${r.name} Renewal (${curr} ${Number(r.amount).toFixed(2)})`);
        const desc = icsEscape(
          `Category: ${r.category} | Cycle: ${r.cadence}${r.notes ? ` | ${r.notes}` : ''}`
        );
        return [
          'BEGIN:VEVENT',
          `UID:subspulse-${r.id}@subspulse.app`,
          `DTSTAMP:${dtstamp}`,
          `DTSTART;VALUE=DATE:${start}`,
          `DTEND;VALUE=DATE:${end}`,
          `RRULE:${cadenceToRrule(r.cadence)}`,
          `SUMMARY:${summary}`,
          `DESCRIPTION:${desc}`,
          'BEGIN:VALARM',
          'TRIGGER:-P3D',
          'ACTION:DISPLAY',
          `DESCRIPTION:${icsEscape(`${r.name} renews in 3 days (${curr} ${Number(r.amount).toFixed(2)})`)}`,
          'END:VALARM',
          'END:VEVENT',
        ].join('\r\n');
      });

    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//SubsPulse//Subscription Renewals//EN',
      'CALSCALE:GREGORIAN',
      'X-WR-CALNAME:SubsPulse Renewals',
      ...events,
      'END:VCALENDAR',
      '',
    ].join('\r\n');

    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="subspulse-renewals.ics"');
    return res.send(ics);
  } catch (err) {
    console.error('Export ICS error:', err);
    return res.status(500).json({ error: 'Failed to export calendar.' });
  }
});

app.post('/api/subscriptions', requireAuth, async (req, res) => {
  try {
    const {
      name,
      amount,
      currency,
      cadence = 'monthly',
      category = 'Other',
      nextBillingDate = '',
      lastChargedDate = '',
      status = 'active',
      notes = '',
      source = 'manual',
    } = req.body || {};

    if (!name || !(Number(amount) > 0)) {
      return res.status(400).json({ error: 'Name and a positive amount are required.' });
    }

    const resolvedCurrency = normalizeCurrency(currency || req.user.currency);

    const { rows } = await pool.query(
      `INSERT INTO subscriptions
        (user_id, name, amount, currency, cadence, category, next_billing_date, last_charged_date, status, notes, source)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING *`,
      [
        req.user.id,
        String(name).trim(),
        Math.round(Number(amount) * 100) / 100,
        resolvedCurrency,
        cadence,
        category,
        nextBillingDate,
        lastChargedDate,
        status,
        notes,
        source,
      ]
    );
    return res.status(201).json({ subscription: mapSubRow(rows[0]) });
  } catch (err) {
    console.error('Create subscription error:', err);
    return res.status(500).json({ error: 'Failed to save subscription.' });
  }
});

app.post('/api/subscriptions/bulk-action', requireAuth, async (req, res) => {
  try {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.filter(Boolean) : [];
    const action = String(req.body?.action || '');

    if (!ids.length) {
      return res.status(400).json({ error: 'No subscriptions selected.' });
    }

    if (action === 'pause' || action === 'resume') {
      const nextStatus = action === 'pause' ? 'paused' : 'active';
      await pool.query(
        'UPDATE subscriptions SET status = $1, updated_at = NOW() WHERE user_id = $2 AND id = ANY($3::uuid[])',
        [nextStatus, req.user.id, ids]
      );
    } else if (action === 'delete') {
      await pool.query(
        'DELETE FROM subscriptions WHERE user_id = $1 AND id = ANY($2::uuid[])',
        [req.user.id, ids]
      );
    } else {
      return res.status(400).json({ error: 'Unsupported bulk action.' });
    }

    const { rows } = await pool.query(
      'SELECT * FROM subscriptions WHERE user_id = $1 ORDER BY created_at DESC',
      [req.user.id]
    );
    return res.json({ subscriptions: rows.map(mapSubRow) });
  } catch (err) {
    console.error('Bulk action error:', err);
    return res.status(500).json({ error: 'Bulk action failed.' });
  }
});

app.post('/api/subscriptions/bulk', requireAuth, async (req, res) => {
  const client = await pool.connect();
  try {
    const items = Array.isArray(req.body?.subscriptions) ? req.body.subscriptions : [];
    const statementPeriod = req.body?.statementPeriod || null;

    await client.query('BEGIN');

    const existingRes = await client.query(
      'SELECT id, LOWER(name) AS lower_name FROM subscriptions WHERE user_id = $1',
      [req.user.id]
    );
    const existingByLowerName = new Map(existingRes.rows.map((r) => [r.lower_name, r.id]));

    let addedCount = 0;
    let updatedCount = 0;

    for (const s of items) {
      if (!s?.name || !(Number(s.amount) > 0)) continue;
      const cleanName = String(s.name).trim();
      const subCurrency = normalizeCurrency(s.currency || req.user.currency);
      const existingId = existingByLowerName.get(cleanName.toLowerCase());

      if (existingId) {
        await client.query(
          `UPDATE subscriptions
           SET amount = $1, currency = $2, cadence = $3, category = $4, next_billing_date = $5,
               last_charged_date = $6, notes = $7, source = $8, confidence = $9,
               occurrences_count = $10, evidence = $11::jsonb, updated_at = NOW()
           WHERE id = $12 AND user_id = $13`,
          [
            Math.round(Number(s.amount) * 100) / 100,
            subCurrency,
            s.cadence || 'monthly',
            s.category || 'Other',
            s.nextBillingDate || '',
            s.lastChargedDate || '',
            s.notes || '',
            s.source || 'statement-scan',
            s.confidence ?? null,
            s.occurrencesCount ?? null,
            JSON.stringify(Array.isArray(s.evidence) ? s.evidence : []),
            existingId,
            req.user.id,
          ]
        );
        updatedCount++;
      } else {
        const ins = await client.query(
          `INSERT INTO subscriptions
            (user_id, name, amount, currency, cadence, category, next_billing_date, last_charged_date, status, notes, source, confidence, occurrences_count, evidence)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb)
           RETURNING id`,
          [
            req.user.id,
            cleanName,
            Math.round(Number(s.amount) * 100) / 100,
            subCurrency,
            s.cadence || 'monthly',
            s.category || 'Other',
            s.nextBillingDate || '',
            s.lastChargedDate || '',
            s.status === 'paused' ? 'paused' : 'active',
            s.notes || '',
            s.source || 'statement-scan',
            s.confidence ?? null,
            s.occurrencesCount ?? null,
            JSON.stringify(Array.isArray(s.evidence) ? s.evidence : []),
          ]
        );
        existingByLowerName.set(cleanName.toLowerCase(), ins.rows[0].id);
        addedCount++;
      }
    }

    if (statementPeriod) {
      await client.query(
        `INSERT INTO scan_history (user_id, bank_name, period_start, period_end, months_covered)
         VALUES ($1, $2, $3, $4, $5)`,
        [
          req.user.id,
          statementPeriod.bankName || 'Uploaded Statement',
          statementPeriod.start || '',
          statementPeriod.end || '',
          Number(statementPeriod.monthsCovered) || 1,
        ]
      );
    }

    await client.query('COMMIT');

    const refreshed = await pool.query(
      'SELECT * FROM subscriptions WHERE user_id = $1 ORDER BY created_at DESC',
      [req.user.id]
    );

    return res.json({
      addedCount,
      updatedCount,
      subscriptions: refreshed.rows.map(mapSubRow),
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Bulk import error:', err);
    return res.status(500).json({ error: 'Failed to import subscriptions.' });
  } finally {
    client.release();
  }
});

app.patch('/api/subscriptions/:id', requireAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const allowed = {
      name: 'name',
      amount: 'amount',
      currency: 'currency',
      cadence: 'cadence',
      category: 'category',
      nextBillingDate: 'next_billing_date',
      lastChargedDate: 'last_charged_date',
      status: 'status',
      notes: 'notes',
    };

    const sets = [];
    const values = [];
    let idx = 1;

    for (const [bodyKey, col] of Object.entries(allowed)) {
      if (req.body[bodyKey] !== undefined) {
        sets.push(`${col} = $${idx++}`);
        if (bodyKey === 'amount') {
          values.push(Math.round(Number(req.body[bodyKey]) * 100) / 100);
        } else if (bodyKey === 'currency') {
          values.push(normalizeCurrency(req.body[bodyKey]));
        } else {
          values.push(req.body[bodyKey]);
        }
      }
    }

    if (sets.length === 0) {
      return res.status(400).json({ error: 'No fields to update.' });
    }

    sets.push(`updated_at = NOW()`);
    values.push(id, req.user.id);

    const { rows } = await pool.query(
      `UPDATE subscriptions SET ${sets.join(', ')} WHERE id = $${idx++} AND user_id = $${idx} RETURNING *`,
      values
    );

    if (!rows[0]) {
      return res.status(404).json({ error: 'Subscription not found.' });
    }
    return res.json({ subscription: mapSubRow(rows[0]) });
  } catch (err) {
    console.error('Update subscription error:', err);
    return res.status(500).json({ error: 'Failed to update subscription.' });
  }
});

app.delete('/api/subscriptions/:id', requireAuth, async (req, res) => {
  try {
    const { rowCount } = await pool.query(
      'DELETE FROM subscriptions WHERE id = $1 AND user_id = $2',
      [req.params.id, req.user.id]
    );
    if (!rowCount) return res.status(404).json({ error: 'Subscription not found.' });
    return res.json({ ok: true });
  } catch (err) {
    console.error('Delete subscription error:', err);
    return res.status(500).json({ error: 'Failed to delete subscription.' });
  }
});

// --- Statement Scanner Routes ---
app.get('/api/sample-statement', (_req, res) => {
  const csv = getSampleStatementCSV();
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="subspulse-statement-sample.csv"');
  res.send(csv);
});

app.post('/api/analyze-sample', requireAuth, async (req, res) => {
  try {
    const buffer = Buffer.from(getSampleStatementCSV(), 'utf-8');
    const userCurrency = normalizeCurrency(req.user.currency);

    const result = await analyzeStatementTwoStage({
      buffer,
      isPdf: false,
      filename: 'Sample Bank Statement',
      openRouterKey: '',
      currency: userCurrency,
    });

    const annotated = await annotateCandidatesWithAlerts(
      result.subscriptions,
      req.user.id,
      userCurrency
    );

    return res.json({
      ...result,
      subscriptions: annotated,
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: err.message || 'Failed to analyze sample statement.' });
  }
});

app.post('/api/analyze-statement', requireAuth, upload.single('statement'), async (req, res) => {
  try {
    const quotaBefore = await getScanQuota(req.user.id);
    if (quotaBefore.remaining <= 0) {
      return res.status(429).json({
        code: 'DAILY_SCAN_LIMIT_REACHED',
        error: `Daily limit reached (${DAILY_SCAN_LIMIT} statement scan per 24 hours). Please try again later.`,
        scanQuota: quotaBefore,
      });
    }

    if (!req.file) {
      return res.status(400).json({ error: 'Please upload a bank statement (PDF, CSV, or Excel).' });
    }

    const { buffer, mimetype, originalname } = req.file;
    const pdfPassword = typeof req.body?.password === 'string' ? req.body.password : '';
    const openRouterKey = process.env.OPENROUTER_API_KEY || '';
    const openRouterModel = process.env.OPENROUTER_MODEL || DEFAULT_OPENROUTER_MODEL;

    const isPdf = mimetype === 'application/pdf' || /\.pdf$/i.test(originalname);
    const isSpreadsheet =
      mimetype.includes('spreadsheet') ||
      mimetype.includes('excel') ||
      mimetype === 'text/csv' ||
      /\.(csv|xlsx|xls|ods)$/i.test(originalname);

    if (!isPdf && !isSpreadsheet) {
      return res.status(400).json({
        error: 'Unsupported file format. Please upload a PDF, CSV, XLSX, or XLS bank statement.',
      });
    }

    const magicErr = validateUploadMagicBytes(buffer, isPdf, originalname);
    if (magicErr) {
      return res.status(400).json({ error: magicErr });
    }

    let workingBuffer = buffer;
    let wasPasswordUnlocked = false;

    if (isPdf) {
      try {
        const unlocked = await ensureUnlockedPdf(buffer, pdfPassword);
        workingBuffer = unlocked.buffer;
        wasPasswordUnlocked = unlocked.wasEncrypted;
      } catch (err) {
        if (err instanceof PdfPasswordError) {
          return res.status(422).json({
            code: err.code,
            error: err.message,
          });
        }
        return res.status(400).json({
          error: err.message || 'Could not read the uploaded PDF.',
        });
      }
    }

    // Record the scan against the user's daily quota only after file validation & PDF unlock succeed
    await pool.query('INSERT INTO statement_scans (user_id, filename) VALUES ($1, $2)', [
      req.user.id,
      originalname,
    ]);

    const userCurrency = normalizeCurrency(req.user.currency);
    const result = await analyzeStatementTwoStage({
      buffer: workingBuffer,
      isPdf,
      filename: originalname,
      openRouterKey: String(openRouterKey),
      openRouterModel: String(openRouterModel),
      currency: userCurrency,
    });

    const [annotated, scanQuota] = await Promise.all([
      annotateCandidatesWithAlerts(result.subscriptions, req.user.id, userCurrency),
      getScanQuota(req.user.id),
    ]);

    return res.json({
      ...result,
      subscriptions: annotated,
      wasPasswordUnlocked,
      scanQuota,
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: err.message || 'Failed to parse statement.' });
  }
});

if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

async function start() {
  await initDb();
  await pruneExpiredSessions();
  await seedDemoUser();

  // Prune expired sessions hourly
  setInterval(pruneExpiredSessions, 60 * 60 * 1000).unref();

  app.listen(PORT, () => {
    console.log(`SubsPulse running on http://localhost:${PORT} (PostgreSQL connected)`);
  });
}

start().catch((err) => {
  console.error('Failed to start SubsPulse:', err.message);
  process.exit(1);
});
