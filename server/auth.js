import crypto from 'node:crypto';
import { pool } from './db.js';

export const SESSION_COOKIE = 'subspulse_session';
const SESSION_DAYS = 30;

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  const [salt, keyHex] = String(storedHash || '').split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

export async function seedDemoUser() {
  if (process.env.NODE_ENV === 'production' || process.env.SEED_DEMO_USER === 'false') return;
  const defaults = [
    {
      email: (process.env.DEMO_USER_EMAIL || 'demo@subspulse.app').trim().toLowerCase(),
      password: process.env.DEMO_USER_PASSWORD || 'demo1234',
      name: process.env.DEMO_USER_NAME || 'Demo User',
    },
    {
      email: 'test@example.com',
      password: 'test',
      name: 'Test User',
    },
  ];

  for (const acct of defaults) {
    const passwordHash = hashPassword(acct.password);
    await pool.query(
      `INSERT INTO users (email, name, password_hash, currency)
       VALUES ($1, $2, $3, 'USD')
       ON CONFLICT (email) DO NOTHING`,
      [acct.email, acct.name, passwordHash]
    );
  }
}

export async function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86400000);
  await pool.query(
    'INSERT INTO sessions (token, user_id, expires_at) VALUES ($1, $2, $3)',
    [token, userId, expiresAt]
  );
  return { token, expiresAt };
}

export async function pruneExpiredSessions() {
  try {
    await pool.query('DELETE FROM sessions WHERE expires_at <= NOW()');
    await pool.query('DELETE FROM password_reset_tokens WHERE expires_at <= NOW()');
  } catch (err) {
    console.warn('Session cleanup warning:', err.message);
  }
}

const RESET_TOKEN_MS = 60 * 60 * 1000; // 1 hour

function hashToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken)).digest('hex');
}

export async function createPasswordResetToken(userId) {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + RESET_TOKEN_MS);

  await pool.query('DELETE FROM password_reset_tokens WHERE user_id = $1', [userId]);
  await pool.query(
    'INSERT INTO password_reset_tokens (token_hash, user_id, expires_at) VALUES ($1, $2, $3)',
    [tokenHash, userId, expiresAt]
  );

  return { rawToken, expiresAt };
}

export async function consumePasswordResetToken(rawToken) {
  if (!rawToken || typeof rawToken !== 'string') return null;
  const tokenHash = hashToken(rawToken.trim());
  const { rows } = await pool.query(
    `DELETE FROM password_reset_tokens
     WHERE token_hash = $1 AND expires_at > NOW()
     RETURNING user_id`,
    [tokenHash]
  );
  return rows[0]?.user_id || null;
}

export function setSessionCookie(res, token, expiresAt) {
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.COOKIE_SECURE === 'true' || process.env.NODE_ENV === 'production',
    expires: expiresAt,
    path: '/',
  });
}

export function clearSessionCookie(res) {
  res.clearCookie(SESSION_COOKIE, { path: '/' });
}

export async function getUserFromRequest(req) {
  const token = req.cookies?.[SESSION_COOKIE];
  if (!token) return null;

  const { rows } = await pool.query(
    `SELECT u.id, u.email, u.name, u.currency, u.created_at
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token = $1 AND s.expires_at > NOW()`,
    [token]
  );
  return rows[0] || null;
}

export async function requireAuth(req, res, next) {
  try {
    const user = await getUserFromRequest(req);
    if (!user) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    req.user = user;
    next();
  } catch (err) {
    console.error('Auth middleware error:', err);
    return res.status(500).json({ error: 'Authentication check failed.' });
  }
}
