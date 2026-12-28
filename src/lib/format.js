export const CURRENCIES = [
  { code: 'USD', symbol: '$', name: 'US Dollar', locale: 'en-US', decimals: 2 },
  { code: 'EUR', symbol: '€', name: 'Euro', locale: 'de-DE', decimals: 2 },
  { code: 'GBP', symbol: '£', name: 'British Pound', locale: 'en-GB', decimals: 2 },
  { code: 'GHS', symbol: 'GH₵', name: 'Ghanaian Cedi', locale: 'en-GH', decimals: 2 },
  { code: 'NGN', symbol: '₦', name: 'Nigerian Naira', locale: 'en-NG', decimals: 2 },
  { code: 'KES', symbol: 'KSh', name: 'Kenyan Shilling', locale: 'en-KE', decimals: 2 },
  { code: 'ZAR', symbol: 'R', name: 'South African Rand', locale: 'en-ZA', decimals: 2 },
  { code: 'CAD', symbol: 'CA$', name: 'Canadian Dollar', locale: 'en-CA', decimals: 2 },
  { code: 'AUD', symbol: 'A$', name: 'Australian Dollar', locale: 'en-AU', decimals: 2 },
  { code: 'INR', symbol: '₹', name: 'Indian Rupee', locale: 'en-IN', decimals: 2 },
  { code: 'JPY', symbol: '¥', name: 'Japanese Yen', locale: 'ja-JP', decimals: 0 },
  { code: 'AED', symbol: 'AED', name: 'UAE Dirham', locale: 'en-AE', decimals: 2 },
];

const CURRENCY_MAP = new Map(CURRENCIES.map((c) => [c.code, c]));

export const DEFAULT_FX_RATES = {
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

export function getCurrency(code = 'USD') {
  return CURRENCY_MAP.get(String(code || 'USD').toUpperCase()) || CURRENCIES[0];
}

export function convertAmount(amount, fromCurrency = 'USD', toCurrency = 'USD', rates = DEFAULT_FX_RATES) {
  const num = Number(amount) || 0;
  const from = String(fromCurrency || 'USD').toUpperCase();
  const to = String(toCurrency || 'USD').toUpperCase();
  if (from === to) return num;
  const map = rates && Object.keys(rates).length ? rates : DEFAULT_FX_RATES;
  const fromRate = Number(map[from]) || Number(DEFAULT_FX_RATES[from]) || 1;
  const toRate = Number(map[to]) || Number(DEFAULT_FX_RATES[to]) || 1;
  return (num / fromRate) * toRate;
}

export function formatCurrency(amount, currencyCode = 'USD', { compact = false } = {}) {
  const curr = getCurrency(currencyCode);
  const num = Number(amount) || 0;
  const spacer = curr.symbol.length > 1 ? ' ' : '';

  if (compact && Math.abs(num) >= 10000) {
    return `${curr.symbol}${spacer}${(num / 1000).toFixed(1)}k`;
  }

  return `${curr.symbol}${spacer}${num.toLocaleString('en-US', {
    minimumFractionDigits: curr.decimals,
    maximumFractionDigits: curr.decimals,
  })}`;
}

export function toMonthlyAmount(amount, cadence) {
  const num = Number(amount) || 0;
  switch (cadence) {
    case 'weekly':
      return num * 4.333;
    case 'quarterly':
      return num / 3;
    case 'annual':
      return num / 12;
    case 'monthly':
    default:
      return num;
  }
}

export function toAnnualAmount(amount, cadence) {
  return toMonthlyAmount(amount, cadence) * 12;
}

export function cadenceLabel(cadence) {
  switch (cadence) {
    case 'weekly':
      return 'Weekly';
    case 'quarterly':
      return 'Quarterly';
    case 'annual':
      return 'Annual';
    case 'monthly':
    default:
      return 'Monthly';
  }
}

export function daysUntil(isoDate) {
  if (!isoDate) return null;
  const now = new Date();
  const today = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  const target = new Date(`${isoDate}T00:00:00Z`);
  if (isNaN(target)) return null;
  return Math.round((target - today) / 86400000);
}

export function formatShortDate(isoDate) {
  if (!isoDate) return '—';
  const d = new Date(`${isoDate}T00:00:00Z`);
  if (isNaN(d)) return isoDate;
  return d.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export const CATEGORIES = [
  'Streaming',
  'Telecom & Internet',
  'Software & AI',
  'Utilities',
  'Fitness & Health',
  'News & Productivity',
  'Other',
];

export const CATEGORY_STYLES = {
  Streaming: {
    color: '#F43F5E',
    bg: 'bg-rose-500/12',
    text: 'text-rose-300',
    border: 'border-rose-500/25',
  },
  'Telecom & Internet': {
    color: '#F59E0B',
    bg: 'bg-amber-500/12',
    text: 'text-amber-300',
    border: 'border-amber-500/25',
  },
  'Software & AI': {
    color: '#10B981',
    bg: 'bg-emerald-500/12',
    text: 'text-emerald-300',
    border: 'border-emerald-500/25',
  },
  Utilities: {
    color: '#0EA5E9',
    bg: 'bg-sky-500/12',
    text: 'text-sky-300',
    border: 'border-sky-500/25',
  },
  'Fitness & Health': {
    color: '#A855F7',
    bg: 'bg-purple-500/12',
    text: 'text-purple-300',
    border: 'border-purple-500/25',
  },
  'News & Productivity': {
    color: '#14B8A6',
    bg: 'bg-teal-500/12',
    text: 'text-teal-300',
    border: 'border-teal-500/25',
  },
  Other: {
    color: '#94A3B8',
    bg: 'bg-slate-500/12',
    text: 'text-slate-300',
    border: 'border-slate-500/25',
  },
};

export function getInitials(name = '') {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '?';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}
