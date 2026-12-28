import { SUPPORTED_CURRENCIES } from './db.js';

// Fallback USD-based FX rates used when offline or upstream API is unreachable
const FALLBACK_RATES = {
  USD: 1,
  EUR: 0.92,
  GBP: 0.79,
  GHS: 15.5,
  NGN: 1550,
  KES: 129,
  ZAR: 18.2,
  CAD: 1.38,
  AUD: 1.53,
  INR: 84.5,
  JPY: 154,
  AED: 3.67,
};

const CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
let cached = {
  rates: { ...FALLBACK_RATES },
  updatedAt: null,
  source: 'fallback',
  fetchedAtMs: 0,
};

export async function getFxRates() {
  const now = Date.now();
  if (cached.fetchedAtMs && now - cached.fetchedAtMs < CACHE_TTL_MS) {
    return {
      base: 'USD',
      rates: cached.rates,
      updatedAt: cached.updatedAt,
      source: cached.source,
    };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    const res = await fetch('https://open.er-api.com/v6/latest/USD', {
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (res.ok) {
      const data = await res.json();
      if (data?.rates && typeof data.rates === 'object') {
        const filtered = {};
        for (const code of SUPPORTED_CURRENCIES) {
          const val = Number(data.rates[code]);
          filtered[code] = Number.isFinite(val) && val > 0 ? val : FALLBACK_RATES[code];
        }
        cached = {
          rates: filtered,
          updatedAt: new Date().toISOString(),
          source: 'live',
          fetchedAtMs: now,
        };
        return {
          base: 'USD',
          rates: cached.rates,
          updatedAt: cached.updatedAt,
          source: cached.source,
        };
      }
    }
  } catch {
    // Fall back gracefully
  }

  cached.fetchedAtMs = now - CACHE_TTL_MS + 15 * 60 * 1000; // retry in 15 min
  return {
    base: 'USD',
    rates: cached.rates,
    updatedAt: cached.updatedAt || new Date().toISOString(),
    source: cached.source,
  };
}
