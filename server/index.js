import 'dotenv/config';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import multer from 'multer';
import { pool, initDb, mapSubRow } from './db.js';
import {
  SESSION_COOKIE,
  hashPassword,
  verifyPassword,
  createSession,
  setSessionCookie,
  clearSessionCookie,
  getUserFromRequest,
  requireAuth,
} from './auth.js';
import { analyzeStatementTwoStage, getSampleStatementCSV } from './parser.js';
import { ensureUnlockedPdf, PdfPasswordError } from './pdfUnlock.js';
import { DEFAULT_OPENROUTER_MODEL } from './openrouter.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(__dirname, '../dist');

const app = express();
const PORT = process.env.PORT || 5173;

app.use(cors({ origin: true, credentials: true }));
app.use(cookieParser());
app.use(express.json());

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 },
});

// --- Health ---
app.get('/api/health', async (_req, res) => {
  let dbConnected = false;
  try {
    await pool.query('SELECT 1');
    dbConnected = true;
  } catch {}
  res.json({
    ok: dbConnected,
    dbConnected,
    hasServerOpenRouterKey: Boolean(process.env.OPENROUTER_API_KEY),
    defaultModel: process.env.OPENROUTER_MODEL || DEFAULT_OPENROUTER_MODEL,
  });
});

// --- Auth Routes ---
app.post('/api/auth/register', async (req, res) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const name = String(req.body?.name || '').trim();
    const password = String(req.body?.password || '');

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
      'INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3) RETURNING id, email, name',
      [email, name, passwordHash]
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

app.post('/api/auth/login', async (req, res) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    const { rows } = await pool.query(
      'SELECT id, email, name, password_hash FROM users WHERE email = $1',
      [email]
    );
    const user = rows[0];
    if (!user || !verifyPassword(password, user.password_hash)) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const { token, expiresAt } = await createSession(user.id);
    setSessionCookie(res, token, expiresAt);

    return res.json({
      user: { id: user.id, email: user.email, name: user.name },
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
      user: { id: user.id, email: user.email, name: user.name },
    });
  } catch (err) {
    console.error('Auth me error:', err);
    return res.status(500).json({ error: 'Failed to check session.' });
  }
});

// --- Subscriptions CRUD (PostgreSQL) ---
app.get('/api/subscriptions', requireAuth, async (req, res) => {
  try {
    const [subsRes, scanRes] = await Promise.all([
      pool.query(
        'SELECT * FROM subscriptions WHERE user_id = $1 ORDER BY created_at DESC',
        [req.user.id]
      ),
      pool.query(
        'SELECT bank_name, period_start, period_end, months_covered, scanned_at FROM scan_history WHERE user_id = $1 ORDER BY scanned_at DESC LIMIT 1',
        [req.user.id]
      ),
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
    });
  } catch (err) {
    console.error('Get subscriptions error:', err);
    return res.status(500).json({ error: 'Failed to load subscriptions.' });
  }
});

app.post('/api/subscriptions', requireAuth, async (req, res) => {
  try {
    const {
      name,
      amount,
      cadence = 'monthly',
      category = 'Other',
      nextBillingDate = '',
      lastChargedDate = '',
      status = 'active',
      notes = '',
      source = 'manual',
    } = req.body || {};

    if (!name || !(Number(amount) > 0)) {
      return res.status(400).json({ error: 'Name and a positive GH₵ amount are required.' });
    }

    const { rows } = await pool.query(
      `INSERT INTO subscriptions
        (user_id, name, amount, cadence, category, next_billing_date, last_charged_date, status, notes, source)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING *`,
      [
        req.user.id,
        String(name).trim(),
        Math.round(Number(amount) * 100) / 100,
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
      const existingId = existingByLowerName.get(cleanName.toLowerCase());

      if (existingId) {
        await client.query(
          `UPDATE subscriptions
           SET amount = $1, cadence = $2, category = $3, next_billing_date = $4,
               last_charged_date = $5, notes = $6, source = $7, confidence = $8,
               occurrences_count = $9, evidence = $10::jsonb, updated_at = NOW()
           WHERE id = $11 AND user_id = $12`,
          [
            Math.round(Number(s.amount) * 100) / 100,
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
            (user_id, name, amount, cadence, category, next_billing_date, last_charged_date, status, notes, source, confidence, occurrences_count, evidence)
           VALUES ($1, $2, $3, $4, $5, $6, $7, 'active', $8, $9, $10, $11, $12::jsonb)
           RETURNING id`,
          [
            req.user.id,
            cleanName,
            Math.round(Number(s.amount) * 100) / 100,
            s.cadence || 'monthly',
            s.category || 'Other',
            s.nextBillingDate || '',
            s.lastChargedDate || '',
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
        values.push(
          bodyKey === 'amount'
            ? Math.round(Number(req.body[bodyKey]) * 100) / 100
            : req.body[bodyKey]
        );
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
  res.setHeader('Content-Disposition', 'attachment; filename="ghana-statement-sample.csv"');
  res.send(csv);
});

app.post('/api/analyze-sample', requireAuth, async (req, res) => {
  try {
    const openRouterKey = req.headers['x-openrouter-api-key'] || process.env.OPENROUTER_API_KEY || '';
    const openRouterModel =
      req.headers['x-openrouter-model'] || process.env.OPENROUTER_MODEL || DEFAULT_OPENROUTER_MODEL;
    const buffer = Buffer.from(getSampleStatementCSV(), 'utf-8');

    const result = await analyzeStatementTwoStage({
      buffer,
      isPdf: false,
      filename: 'GCB / Stanbic Sample Statement',
      openRouterKey: String(openRouterKey),
      openRouterModel: String(openRouterModel),
    });
    return res.json(result);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: err.message || 'Failed to analyze sample statement.' });
  }
});

app.post('/api/analyze-statement', requireAuth, upload.single('statement'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Please upload a bank statement (PDF, CSV, or Excel).' });
    }

    const { buffer, mimetype, originalname } = req.file;
    const pdfPassword = typeof req.body?.password === 'string' ? req.body.password : '';
    const openRouterKey = req.headers['x-openrouter-api-key'] || process.env.OPENROUTER_API_KEY || '';
    const openRouterModel =
      req.headers['x-openrouter-model'] || process.env.OPENROUTER_MODEL || DEFAULT_OPENROUTER_MODEL;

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

    const result = await analyzeStatementTwoStage({
      buffer: workingBuffer,
      isPdf,
      filename: originalname,
      openRouterKey: String(openRouterKey),
      openRouterModel: String(openRouterModel),
    });

    return res.json({
      ...result,
      wasPasswordUnlocked,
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
  app.listen(PORT, () => {
    console.log(`CediPulse running on http://localhost:${PORT} (PostgreSQL connected)`);
  });
}

start().catch((err) => {
  console.error('Failed to start CediPulse:', err.message);
  process.exit(1);
});
