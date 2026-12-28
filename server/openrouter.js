const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
export const DEFAULT_OPENROUTER_MODEL = 'deepseek/deepseek-chat';

const ALLOWED_CATEGORIES = [
  'Streaming',
  'Telecom & Internet',
  'Software & AI',
  'Utilities',
  'Fitness & Health',
  'News & Productivity',
  'Other',
];

async function callOpenRouter({ apiKey, model, systemPrompt, userContent }) {
  const response = await fetch(OPENROUTER_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': process.env.APP_URL || 'http://localhost:5173',
      'X-Title': 'SubsPulse Subscription Tracker',
    },
    body: JSON.stringify({
      model: model || DEFAULT_OPENROUTER_MODEL,
      temperature: 0.1,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userContent },
      ],
    }),
  });

  if (!response.ok) {
    const errBody = await response.text().catch(() => '');
    throw new Error(`OpenRouter HTTP ${response.status}: ${errBody.slice(0, 200)}`);
  }

  const data = await response.json();
  const content = data?.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error('OpenRouter returned an empty response.');
  }

  const cleanedJson = content.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  return {
    parsed: JSON.parse(cleanedJson),
    modelUsed: data?.model || model,
  };
}

/**
 * Full-statement AI extractor via OpenRouter (configured on backend via env vars).
 * Reads the locally-extracted PDF/spreadsheet text (including multi-line wrapped narrations
 * like "VISA POS PURCHASE\nNETFLIX AT NETFLIX.COM" or "GOOGLE *YOUTUBE PREMIUM"),
 * excludes non-trackable items (bank transfers, POS refunds, reversals, ATM, salary),
 * and returns a clean list of likely & possible subscriptions.
 */
export async function extractSubscriptionsFromTextWithOpenRouter({
  text,
  filename,
  apiKey,
  model = DEFAULT_OPENROUTER_MODEL,
  currency = 'USD',
}) {
  // Lightly mask 10+ digit account numbers before sending
  const sanitizedText = text.replace(/\b\d{10,16}\b/g, '[ACCT]').slice(0, 60000);

  const systemPrompt = `You are an expert financial analyst for personal bank and card statements (user's display currency: ${currency}).
You are given raw text extracted from a bank statement PDF or spreadsheet. Bank PDFs often wrap one transaction's description across 2–4 lines (for example: line 1 says "VISA POS PURCHASE 15.99" and line 2 says "NETFLIX AT NETFLIX.COM" or "GOOGLE YOUTUBE PREMIUM").

Your job:
1. Read ALL pages carefully and stitch multi-line transaction descriptions together so you extract the REAL merchant name (never output generic labels like "VISA POS Purchase" when the merchant name like Netflix, YouTube Premium, Spotify, Apple, OpenAI, DSTV, MTN Fibre, etc. appears on the same or adjacent line!).
2. EXCLUDE non-trackable transactions completely:
   - Bank transfers (wire, ACH, SEPA, GIP, NIP, instant transfer, MoMo transfer, Zelle, Venmo, P2P transfers)
   - POS refunds, reversals, chargebacks
   - Incoming credits, salaries, deposits, interest
   - ATM cash withdrawals, bank fees / SMS alert charges
3. Group charges from the same merchant across the statement and output every trackable subscription or possible subscription candidate.
4. For each candidate, set:
   - "name": Clean, recognizable brand/service name (e.g. "Netflix", "YouTube Premium", "Spotify", "ChatGPT Plus", "Apple iCloud+", "Starlink", "DSTV")
   - "amount": Most recent debit amount as shown on the statement (positive number)
   - "currency": 3-letter ISO currency code (default "${currency}" if statement currency is unclear)
   - "cadence": "weekly" | "monthly" | "quarterly" | "annual"
   - "category": One of: ${ALLOWED_CATEGORIES.join(', ')}
   - "likelihood": "high" (clear subscription: streaming, telecom/broadband, SaaS/AI, cloud, gym, utilities, insurance, memberships) or "possible" (ambiguous online/card charge that might be a subscription)
   - "lastChargedDate": YYYY-MM-DD
   - "nextBillingDate": YYYY-MM-DD (predicted next renewal based on cadence)
   - "occurrencesCount": number of times charged in this statement
   - "notes": Brief 1-sentence note explaining what it is
   - "evidence": Array of { "date": "YYYY-MM-DD", "narration": "full stitched narration", "amount": number }

Return ONLY valid JSON of this exact shape:
{
  "statementPeriod": { "start": "YYYY-MM-DD", "end": "YYYY-MM-DD", "monthsCovered": 1, "bankName": "Bank Name" },
  "totalTransactionsScanned": 42,
  "subscriptions": [ ... ]
}`;

  const { parsed, modelUsed } = await callOpenRouter({
    apiKey,
    model,
    systemPrompt,
    userContent: `Statement file: ${filename}\n\nExtracted text:\n${sanitizedText}`,
  });

  const subs = Array.isArray(parsed.subscriptions) ? parsed.subscriptions : [];
  const normalizedSubs = subs
    .filter((s) => s && s.name && Number(s.amount) > 0)
    .map((s) => {
      const likelihood = s.likelihood === 'high' ? 'high' : 'possible';
      const category = ALLOWED_CATEGORIES.includes(s.category) ? s.category : 'Other';
      const cadence = ['weekly', 'monthly', 'quarterly', 'annual'].includes(s.cadence)
        ? s.cadence
        : 'monthly';
      const evidence = Array.isArray(s.evidence) ? s.evidence : [];
      return {
        name: String(s.name).trim(),
        amount: Math.round(Number(s.amount) * 100) / 100,
        currency: typeof s.currency === 'string' && s.currency.trim() ? s.currency.trim().toUpperCase() : currency,
        cadence,
        category,
        lastChargedDate: s.lastChargedDate || evidence[evidence.length - 1]?.date || new Date().toISOString().slice(0, 10),
        nextBillingDate: s.nextBillingDate || new Date().toISOString().slice(0, 10),
        confidence: likelihood === 'high' ? 94 : 65,
        likelihood,
        recommended: likelihood === 'high',
        occurrencesCount: Number(s.occurrencesCount) || Math.max(1, evidence.length),
        notes: typeof s.notes === 'string' ? s.notes : '',
        evidence,
      };
    });

  const rank = { high: 0, possible: 1 };
  normalizedSubs.sort((a, b) => rank[a.likelihood] - rank[b.likelihood] || b.amount - a.amount);

  return {
    statementPeriod: parsed.statementPeriod || {
      start: new Date().toISOString().slice(0, 10),
      end: new Date().toISOString().slice(0, 10),
      monthsCovered: 1,
      bankName: filename.replace(/\.[^.]+$/, ''),
    },
    totalTransactionsScanned: Number(parsed.totalTransactionsScanned) || normalizedSubs.length,
    subscriptions: normalizedSubs,
    modelUsed,
  };
}
