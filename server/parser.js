import * as XLSX from 'xlsx';
import { extractPdfText, parseTransactionsFromText } from './pdfExtract.js';
import {
  extractSubscriptionsFromTextWithOpenRouter,
  DEFAULT_OPENROUTER_MODEL,
} from './openrouter.js';

// Built-in dictionary for Ghana + global subscription merchants (offline Stage 1)
const KNOWN_MERCHANTS = [
  { match: /netflix/i, name: 'Netflix', category: 'Streaming' },
  { match: /spotify/i, name: 'Spotify', category: 'Streaming' },
  { match: /dstv|multichoice|gotv/i, name: 'DSTV / MultiChoice', category: 'Streaming' },
  { match: /showmax/i, name: 'Showmax', category: 'Streaming' },
  { match: /youtube|google\s*\*?youtube/i, name: 'YouTube Premium', category: 'Streaming' },
  { match: /amazon\s*prime|prime\s*video/i, name: 'Amazon Prime', category: 'Streaming' },
  { match: /apple\.com|icloud/i, name: 'Apple iCloud+', category: 'Software & AI' },
  { match: /openai|chatgpt/i, name: 'ChatGPT Plus', category: 'Software & AI' },
  { match: /anthropic|claude/i, name: 'Claude Pro', category: 'Software & AI' },
  { match: /adobe/i, name: 'Adobe Creative Cloud', category: 'Software & AI' },
  { match: /canva/i, name: 'Canva Pro', category: 'Software & AI' },
  { match: /microsoft|office\s*365/i, name: 'Microsoft 365', category: 'Software & AI' },
  { match: /google\s*(one|workspace|storage|cloud)/i, name: 'Google One / Cloud', category: 'Software & AI' },
  { match: /github/i, name: 'GitHub', category: 'Software & AI' },
  { match: /figma/i, name: 'Figma', category: 'Software & AI' },
  { match: /vercel|netlify|heroku|digitalocean|aws|cloudflare/i, name: 'Cloud Hosting', category: 'Software & AI' },
  { match: /linkedin/i, name: 'LinkedIn Premium', category: 'News & Productivity' },
  { match: /notion/i, name: 'Notion', category: 'News & Productivity' },
  { match: /mtn.*(fibre|fiber|broadband|turbonet|postpaid)/i, name: 'MTN Fibre Broadband', category: 'Telecom & Internet' },
  { match: /telecel|vodafone.*(broadband|fibre|postpaid)/i, name: 'Telecel Broadband', category: 'Telecom & Internet' },
  { match: /starlink/i, name: 'Starlink Ghana', category: 'Telecom & Internet' },
  { match: /airteltigo/i, name: 'AirtelTigo Postpaid', category: 'Telecom & Internet' },
  { match: /ecg|gwcl|water/i, name: 'Utility Service', category: 'Utilities' },
  { match: /gym|fitness|pippa|pulse\s*fitness/i, name: 'Gym Membership', category: 'Fitness & Health' },
  { match: /insurance|enterprise\s*life|old\s*mutual|prudential|starlife/i, name: 'Insurance Plan', category: 'Other' },
];

// Hard-excluded non-trackable transactions (bank transfers, refunds, ATM, income)
const EXCLUDE_PATTERNS = [
  /salary|payroll|credit\s*interest|opening\s*balance|closing\s*balance/i,
  /pos\s*refund|refund|reversal|reversed|chargeback/i,
  /bank\s*transfer|instant\s*transfer|momo\s*transfer|mobile\s*money\s*transfer|nip\s*transfer|gip\s*transfer|ach\s*transfer|ft\s*transfer|funds\s*transfer|interbank\s*transfer/i,
  /atm\s*wdl|atm\s*withdrawal|cash\s*withdrawal|cash\s*deposit/i,
  /sms\s*alert\s*fee|maintenance\s*fee|cot\s*charge|stamp\s*duty|e-?levy/i,
];

// Retail / ride-hailing (kept as "unlikely" in All Candidates rather than recommended)
const UNLIKELY_PATTERNS = [
  /melcom|shoprite|palace\s*mall|maxmart|game\s*stores|kfc|papaye|chopbox|pizzaman|chickenman/i,
  /bolt\.eu|uber\s*trip|yango|shell\s|totalenergies|goil\s/i,
];

function parseAmount(val) {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (!val) return 0;
  const cleaned = String(val)
    .replace(/GH[S₵]|USD|EUR|GBP|NGN|KES|KSh|ZAR|CAD|AUD|INR|JPY|AED|[$€£₦₵₹¥,\s]/gi, '')
    .replace(/\(([^)]+)\)/, '-$1');
  const num = parseFloat(cleaned);
  return Number.isFinite(num) ? num : 0;
}

function normalizeDate(val) {
  if (!val) return null;
  if (val instanceof Date && !isNaN(val)) {
    return val.toISOString().slice(0, 10);
  }
  const s = String(val).trim();
  const iso = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (iso) {
    return `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`;
  }
  const dmy = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})/);
  if (dmy) {
    const year = dmy[3].length === 2 ? `20${dmy[3]}` : dmy[3];
    return `${year}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  }
  const parsed = new Date(s);
  if (!isNaN(parsed)) return parsed.toISOString().slice(0, 10);
  return null;
}

function normalizeMerchant(narration) {
  for (const km of KNOWN_MERCHANTS) {
    if (km.match.test(narration)) {
      return { key: km.name.toLowerCase(), name: km.name, category: km.category, known: true };
    }
  }
  const cleaned = narration
    .replace(/\b(visa|mastercard|pos|purch|purchase|transaction|txn|web|online|card|debit|autopay|dd|direct\s*debit|ghs|gh|accra|kumasi|tema|at)\b/gi, ' ')
    .replace(/\b\d{3,}\b/g, ' ')
    .replace(/[^a-zA-Z0-9&\s+.-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const words = cleaned.split(' ').slice(0, 4).join(' ');
  const display = words
    ? words.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase())
    : narration.slice(0, 32);

  return {
    key: display.toLowerCase().replace(/[^a-z0-9]/g, ''),
    name: display,
    category: 'Other',
    known: false,
  };
}

function addDays(isoDate, days) {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function addMonths(isoDate, months) {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
}

export function extractTransactionsFromSpreadsheet(buffer) {
  const workbook = XLSX.read(buffer, { type: 'buffer', cellDates: true });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json(sheet, { defval: '' });

  if (!rows.length) {
    throw new Error('No rows found in the uploaded spreadsheet.');
  }

  const keys = Object.keys(rows[0]);
  const dateKey = keys.find((k) => /date|time/i.test(k)) || keys[0];
  const descKey = keys.find((k) => /desc|narr|merchant|detail|particular|memo|payee/i.test(k)) || keys[1];
  const debitKey = keys.find((k) => /debit|withdraw|outflow|spent|charge/i.test(k));
  const creditKey = keys.find((k) => /credit|deposit|inflow/i.test(k));
  const amountKey = keys.find((k) => /amount|value|total|price|usd|eur|gbp|ghs|ngn|kes|zar|cedi/i.test(k));

  const txns = [];
  for (const row of rows) {
    const date = normalizeDate(row[dateKey]);
    const narration = String(row[descKey] || '').trim();
    if (!date || !narration) continue;

    let amount = 0;
    if (debitKey) {
      amount = Math.abs(parseAmount(row[debitKey]));
      if (amount === 0 && creditKey && parseAmount(row[creditKey]) > 0) continue;
    } else if (amountKey) {
      const raw = parseAmount(row[amountKey]);
      if (raw === 0) continue;
      amount = Math.abs(raw);
    }

    if (amount <= 0) continue;
    txns.push({ date, narration, amount });
  }
  return txns;
}

function spreadsheetToCsvText(buffer) {
  const workbook = XLSX.read(buffer, { type: 'buffer', cellDates: true });
  return workbook.SheetNames.map((name) =>
    XLSX.utils.sheet_to_csv(workbook.Sheets[name], { blankrows: false })
  ).join('\n');
}

export function extractSubscriptionCandidates(txns, filename) {
  txns.sort((a, b) => a.date.localeCompare(b.date));
  const start = txns[0]?.date || new Date().toISOString().slice(0, 10);
  const end = txns[txns.length - 1]?.date || start;
  const distinctMonths = new Set(txns.map((t) => t.date.slice(0, 7)));

  const groups = new Map();
  for (const t of txns) {
    if (EXCLUDE_PATTERNS.some((p) => p.test(t.narration))) continue;

    const norm = normalizeMerchant(t.narration);
    if (!norm.key) continue;
    if (!groups.has(norm.key)) {
      groups.set(norm.key, {
        ...norm,
        isUnlikely: UNLIKELY_PATTERNS.some((p) => p.test(t.narration)),
        items: [],
      });
    }
    groups.get(norm.key).items.push(t);
  }

  const subscriptions = [];
  for (const group of groups.values()) {
    const items = group.items.sort((a, b) => a.date.localeCompare(b.date));
    const uniqueMonths = new Set(items.map((i) => i.date.slice(0, 7)));

    const amounts = items.map((i) => i.amount).sort((a, b) => a - b);
    const median = amounts[Math.floor(amounts.length / 2)];
    const maxDeviation = Math.max(...amounts.map((a) => Math.abs(a - median) / Math.max(median, 1)));

    const gaps = [];
    for (let i = 1; i < items.length; i++) {
      const diff = (new Date(items[i].date) - new Date(items[i - 1].date)) / 86400000;
      if (diff > 0) gaps.push(diff);
    }
    const avgGap = gaps.length ? gaps.reduce((s, g) => s + g, 0) / gaps.length : 30;

    let cadence = 'monthly';
    if (items.length >= 2) {
      if (avgGap <= 10) cadence = 'weekly';
      else if (avgGap >= 75 && avgGap <= 110) cadence = 'quarterly';
      else if (avgGap >= 300) cadence = 'annual';
    }

    const lastDate = items[items.length - 1].date;
    let nextBillingDate = addMonths(lastDate, 1);
    if (cadence === 'weekly') nextBillingDate = addDays(lastDate, 7);
    else if (cadence === 'quarterly') nextBillingDate = addMonths(lastDate, 3);
    else if (cadence === 'annual') nextBillingDate = addMonths(lastDate, 12);

    const isRecurringConsistent =
      items.length >= 2 && (maxDeviation <= 0.15 || group.known) && !group.isUnlikely;

    let likelihood = 'possible';
    let confidence = 45;
    let notes = 'Single charge found — select if this is a subscription you want to track.';

    if (isRecurringConsistent && uniqueMonths.size >= 2) {
      likelihood = 'high';
      confidence = Math.min(99, 78 + (uniqueMonths.size >= 3 ? 15 : 8) + (group.known ? 5 : 0));
      notes = `Recurring ${cadence} charge seen ${items.length}x across ${uniqueMonths.size} months${maxDeviation > 0.01 ? ' (FX variance)' : ''}.`;
    } else if (group.known && !group.isUnlikely) {
      likelihood = 'high';
      confidence = items.length >= 2 ? 92 : 86;
      notes =
        items.length >= 2
          ? `Known subscription service charged ${items.length}x.`
          : 'Recognized subscription service in this statement.';
    } else if (group.isUnlikely) {
      likelihood = 'unlikely';
      confidence = 20;
      notes = 'Likely one-off retail or ride — included under All Candidates.';
    } else if (items.length >= 2) {
      likelihood = 'possible';
      confidence = 62;
      notes = `Charged ${items.length}x with varying amounts — review to confirm if recurring.`;
    }

    subscriptions.push({
      name: group.name,
      amount: Math.round(items[items.length - 1].amount * 100) / 100,
      cadence,
      category: group.category,
      lastChargedDate: lastDate,
      nextBillingDate,
      confidence,
      likelihood,
      recommended: likelihood === 'high',
      occurrencesCount: items.length,
      notes,
      evidence: items.map((i) => ({
        date: i.date,
        narration: i.narration,
        amount: i.amount,
      })),
    });
  }

  const rank = { high: 0, possible: 1, unlikely: 2 };
  subscriptions.sort(
    (a, b) => rank[a.likelihood] - rank[b.likelihood] || b.confidence - a.confidence || b.amount - a.amount
  );

  return {
    statementPeriod: {
      start,
      end,
      monthsCovered: Math.max(1, distinctMonths.size),
      bankName: filename.replace(/\.[^.]+$/, '') || 'Uploaded Statement',
    },
    totalTransactionsScanned: txns.length,
    subscriptions,
  };
}

/**
 * 2-stage statement analysis pipeline:
 *   Stage 1 (Local): Unlock PDF -> extract raw text via pdfjs-dist / macOS Vision OCR (or SheetJS CSV)
 *   Stage 2 (OpenRouter when configured): Passes the full locally-extracted text to OpenRouter so
 *     multi-line narrations ("VISA POS PURCHASE\nNETFLIX AT NETFLIX.COM") and all pages are parsed accurately.
 *   Fallback (No OpenRouter key): Uses our upgraded multi-line local parser + Ghana/global merchant dictionary.
 */
export async function analyzeStatementTwoStage({
  buffer,
  isPdf,
  filename,
  openRouterKey,
  openRouterModel = DEFAULT_OPENROUTER_MODEL,
  currency = 'USD',
}) {
  let rawText = '';
  let extractionMethod = 'spreadsheet';
  let pageCount = 1;

  if (isPdf) {
    const extracted = await extractPdfText(buffer);
    rawText = extracted.text;
    extractionMethod = extracted.method;
    pageCount = extracted.pageCount || 1;
  } else {
    rawText = spreadsheetToCsvText(buffer);
  }

  let warning = null;

  // When OpenRouter key is configured on the server, let the model parse the full extracted text
  // so multi-line bank PDF narrations & all pages are understood with high accuracy!
  if (openRouterKey && rawText.trim().length > 20) {
    try {
      const aiResult = await extractSubscriptionsFromTextWithOpenRouter({
        text: rawText,
        filename,
        apiKey: openRouterKey,
        model: openRouterModel,
        currency,
      });
      return {
        engine: `openrouter:${aiResult.modelUsed}`,
        extractionMethod,
        pageCount,
        aiModelUsed: aiResult.modelUsed,
        warning: null,
        statementPeriod: aiResult.statementPeriod,
        totalTransactionsScanned: aiResult.totalTransactionsScanned,
        subscriptions: aiResult.subscriptions,
      };
    } catch (err) {
      console.warn('OpenRouter full-text extraction failed, falling back to local parser:', err.message);
      warning = `OpenRouter failed (${err.message}); used local multi-line parser instead.`;
    }
  }

  // Offline / fallback path: upgraded multi-line local parser
  const txns = isPdf
    ? parseTransactionsFromText(rawText)
    : extractTransactionsFromSpreadsheet(buffer);

  const localResult = extractSubscriptionCandidates(txns, filename);

  return {
    engine: 'local-pattern-engine',
    extractionMethod,
    pageCount,
    aiModelUsed: null,
    warning,
    statementPeriod: localResult.statementPeriod,
    totalTransactionsScanned: localResult.totalTransactionsScanned,
    subscriptions: localResult.subscriptions,
  };
}

export function getSampleStatementCSV() {
  return [
    'Date,Narration,Debit,Credit,Balance',
    '2026-10-01,SALARY DIRECT DEPOSIT OCT 2026,,4800.00,7120.00',
    '2026-10-02,STARLINK INTERNET AUTOPAY,120.00,,7000.00',
    '2026-10-04,VISA POS NETFLIX.COM,15.49,,6984.51',
    '2026-10-05,POS WHOLE FOODS MARKET,112.40,,6872.11',
    '2026-10-07,GOOGLE *YOUTUBE PREMIUM,13.99,,6858.12',
    '2026-10-09,VISA POS SPOTIFY AB,11.99,,6846.13',
    '2026-10-11,POS SHELL FUEL STATION,54.00,,6792.13',
    '2026-10-12,VISA POS OPENAI *CHATGPT PLUS,20.00,,6772.13',
    '2026-10-15,POS PULSE FITNESS GYM MEMBERSHIP,49.00,,6723.13',
    '2026-10-18,VISA POS APPLE.COM/BILL ICLOUD+ 200GB,2.99,,6720.14',
    '2026-10-19,UBER TRIP DOWNTOWN,24.50,,6695.64',
    '2026-10-22,GITHUB PRO SUBSCRIPTION,4.00,,6691.64',
    '2026-10-27,BANK TRANSFER TO ALEX CHEN,250.00,,6441.64',
    '2026-11-01,SALARY DIRECT DEPOSIT NOV 2026,,4800.00,11241.64',
    '2026-11-02,STARLINK INTERNET AUTOPAY,120.00,,11121.64',
    '2026-11-04,VISA POS NETFLIX.COM,15.49,,11106.15',
    '2026-11-07,GOOGLE *YOUTUBE PREMIUM,13.99,,11092.16',
    '2026-11-09,VISA POS SPOTIFY AB,11.99,,11080.17',
    '2026-11-12,VISA POS OPENAI *CHATGPT PLUS,20.00,,11060.17',
    '2026-11-15,POS PULSE FITNESS GYM MEMBERSHIP,49.00,,11011.17',
    '2026-11-18,VISA POS APPLE.COM/BILL ICLOUD+ 200GB,2.99,,11008.18',
    '2026-11-22,GITHUB PRO SUBSCRIPTION,4.00,,11004.18',
    '2026-12-01,SALARY DIRECT DEPOSIT DEC 2026,,4800.00,15804.18',
    '2026-12-02,STARLINK INTERNET AUTOPAY,120.00,,15684.18',
    '2026-12-04,VISA POS NETFLIX.COM,15.49,,15668.69',
    '2026-12-07,GOOGLE *YOUTUBE PREMIUM,13.99,,15654.70',
    '2026-12-09,VISA POS SPOTIFY AB,11.99,,15642.71',
    '2026-12-12,VISA POS OPENAI *CHATGPT PLUS,20.00,,15622.71',
    '2026-12-15,POS PULSE FITNESS GYM MEMBERSHIP,49.00,,15573.71',
    '2026-12-18,VISA POS APPLE.COM/BILL ICLOUD+ 200GB,2.99,,15570.72',
    '2026-12-22,GITHUB PRO SUBSCRIPTION,4.00,,15566.72',
  ].join('\n');
}
