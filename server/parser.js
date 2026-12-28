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
  const cleaned = String(val).replace(/GH[S₵]|₵|,|\s/gi, '').replace(/\(([^)]+)\)/, '-$1');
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
  const amountKey = keys.find((k) => /amount|value|total|ghs|cedi/i.test(k));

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

  // When OpenRouter key is configured, let the model parse the full extracted text directly
  // so multi-line bank PDF narrations & all pages are understood with high accuracy!
  if (openRouterKey && rawText.trim().length > 20) {
    try {
      const aiResult = await extractSubscriptionsFromTextWithOpenRouter({
        text: rawText,
        filename,
        apiKey: openRouterKey,
        model: openRouterModel,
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
    'Date,Narration,Debit (GHS),Credit (GHS),Balance (GHS)',
    '2026-10-01,SALARY CREDIT OCT 2026,,18500.00,24120.00',
    '2026-10-02,POS PURCH MTN GH FIBRE BROADBAND ACCRA,395.00,,23725.00',
    '2026-10-04,VISA POS NETFLIX.COM AMSTERDAM NL,152.40,,23572.60',
    '2026-10-05,POS MELCOM PLUS NORTH INDUSTRIAL,620.00,,22952.60',
    '2026-10-07,E-ZEE MULTICHOICE GHANA DSTV COMPACT,295.00,,22657.60',
    '2026-10-09,VISA POS SPOTIFY AB STOCKHOLM,42.50,,22615.10',
    '2026-10-11,POS SHELL EAST LEGON FUEL,480.00,,22135.10',
    '2026-10-12,VISA POS OPENAI *CHATGPT PLUS,318.00,,21817.10',
    '2026-10-15,POS PIPPAS HEALTH CENTER GYM OSU,450.00,,21367.10',
    '2026-10-18,VISA POS APPLE.COM/BILL ICLOUD+ 200GB,48.00,,21319.10',
    '2026-10-19,BOLT.EU TRIP ACCRA GH,85.00,,21234.10',
    '2026-10-22,TELECEL GHANA POSTPAID FIBRE,260.00,,20974.10',
    '2026-10-24,POS SHOPRITE ACCRA MALL,740.00,,20234.10',
    '2026-10-27,MOMO TRANSFER TO KWAME MENSAH,500.00,,19734.10',
    '2026-11-01,SALARY CREDIT NOV 2026,,18500.00,38234.10',
    '2026-11-02,POS PURCH MTN GH FIBRE BROADBAND ACCRA,395.00,,37839.10',
    '2026-11-04,VISA POS NETFLIX.COM AMSTERDAM NL,154.10,,37685.00',
    '2026-11-06,POS KFC OSU OXFORD ST,165.00,,37520.00',
    '2026-11-07,E-ZEE MULTICHOICE GHANA DSTV COMPACT,295.00,,37225.00',
    '2026-11-09,VISA POS SPOTIFY AB STOCKHOLM,43.00,,37182.00',
    '2026-11-12,VISA POS OPENAI *CHATGPT PLUS,322.50,,36859.50',
    '2026-11-15,POS PIPPAS HEALTH CENTER GYM OSU,450.00,,36409.50',
    '2026-11-18,VISA POS APPLE.COM/BILL ICLOUD+ 200GB,48.50,,36361.00',
    '2026-11-22,TELECEL GHANA POSTPAID FIBRE,260.00,,36101.00',
    '2026-11-25,POS MAXMART 37 ACCRA,510.00,,35591.00',
    '2026-12-01,SALARY CREDIT DEC 2026,,18500.00,54091.00',
    '2026-12-02,POS PURCH MTN GH FIBRE BROADBAND ACCRA,395.00,,53696.00',
    '2026-12-04,VISA POS NETFLIX.COM AMSTERDAM NL,155.00,,53541.00',
    '2026-12-07,E-ZEE MULTICHOICE GHANA DSTV COMPACT,295.00,,53246.00',
    '2026-12-09,VISA POS SPOTIFY AB STOCKHOLM,43.20,,53202.80',
    '2026-12-12,VISA POS OPENAI *CHATGPT PLUS,324.00,,52878.80',
    '2026-12-15,POS PIPPAS HEALTH CENTER GYM OSU,450.00,,52428.80',
    '2026-12-18,VISA POS APPLE.COM/BILL ICLOUD+ 200GB,49.00,,52379.80',
    '2026-12-21,POS PALACE MALL SPINTEX,890.00,,51489.80',
    '2026-12-22,TELECEL GHANA POSTPAID FIBRE,260.00,,51229.80',
  ].join('\n');
}
