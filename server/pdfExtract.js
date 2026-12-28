import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';

const execFileAsync = promisify(execFile);

const MACOS_VISION_SWIFT = `
import Foundation
import PDFKit
import Vision
import AppKit

let args = CommandLine.arguments
guard args.count > 1 else { exit(1) }
let url = URL(fileURLWithPath: args[1])
guard let doc = PDFDocument(url: url) else { exit(2) }

var allLines: [String] = []

for pageIdx in 0..<doc.pageCount {
    guard let page = doc.page(at: pageIdx) else { continue }
    let bounds = page.bounds(for: .mediaBox)
    let scale: CGFloat = 2.0
    let width = max(1, Int(bounds.width * scale))
    let height = max(1, Int(bounds.height * scale))

    guard let ctx = CGContext(
        data: nil,
        width: width,
        height: height,
        bitsPerComponent: 8,
        bytesPerRow: 0,
        space: CGColorSpaceCreateDeviceRGB(),
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
    ) else { continue }

    ctx.setFillColor(NSColor.white.cgColor)
    ctx.fill(CGRect(x: 0, y: 0, width: width, height: height))
    ctx.scaleBy(x: scale, y: scale)
    page.draw(with: .mediaBox, to: ctx)

    guard let cgImage = ctx.makeImage() else { continue }

    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.usesLanguageCorrection = false

    let handler = VNImageRequestHandler(cgImage: cgImage, options: [:])
    try? handler.perform([request])

    guard let observations = request.results else { continue }
    let sorted = observations.sorted { a, b in
        if abs(a.boundingBox.midY - b.boundingBox.midY) > 0.012 {
            return a.boundingBox.midY > b.boundingBox.midY
        }
        return a.boundingBox.minX < b.boundingBox.minX
    }

    var currentY: CGFloat? = nil
    var rowTokens: [String] = []
    for obs in sorted {
        guard let top = obs.topCandidates(1).first else { continue }
        let y = obs.boundingBox.midY
        if let cy = currentY, abs(y - cy) > 0.012 {
            if !rowTokens.isEmpty {
                allLines.append(rowTokens.joined(separator: "  "))
                rowTokens = []
            }
            currentY = y
        } else if currentY == nil {
            currentY = y
        }
        rowTokens.append(top.string)
    }
    if !rowTokens.isEmpty {
        allLines.append(rowTokens.joined(separator: "  "))
    }
}

print(allLines.joined(separator: "\\n"))
`;

async function extractTextWithPdfJs(buffer) {
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
    isEvalSupported: false,
    disableFontFace: true,
  });

  const pdf = await loadingTask.promise;
  const allLines = [];

  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();

    // Group items into visual rows by Y coordinate (within ~3.5pt)
    const rows = [];
    for (const item of content.items) {
      const str = (item.str || '').trim();
      if (!str) continue;
      const x = item.transform?.[4] ?? 0;
      const y = item.transform?.[5] ?? 0;

      let row = rows.find((r) => Math.abs(r.y - y) <= 3.5);
      if (!row) {
        row = { y, items: [] };
        rows.push(row);
      }
      row.items.push({ x, str });
    }

    rows.sort((a, b) => b.y - a.y);
    allLines.push(`--- PAGE ${p} ---`);
    for (const row of rows) {
      row.items.sort((a, b) => a.x - b.x);
      allLines.push(row.items.map((i) => i.str).join('  '));
    }
  }

  return {
    text: allLines.join('\n'),
    pageCount: pdf.numPages,
    method: 'pdfjs-text',
  };
}

async function extractTextWithMacVision(buffer) {
  if (process.platform !== 'darwin') {
    throw new Error('Scanned image PDF OCR fallback is only available on macOS.');
  }

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'subspulse-ocr-'));
  const pdfPath = path.join(tmpDir, 'statement.pdf');
  const swiftPath = path.join(tmpDir, 'ocr.swift');

  try {
    await fs.writeFile(pdfPath, buffer);
    await fs.writeFile(swiftPath, MACOS_VISION_SWIFT);
    const { stdout } = await execFileAsync('swift', [swiftPath, pdfPath], {
      timeout: 60000,
      maxBuffer: 10 * 1024 * 1024,
    });
    return {
      text: stdout || '',
      method: 'macos-vision-ocr',
    };
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

async function extractTextWithTesseract(buffer) {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'subspulse-tess-'));
  const pdfPath = path.join(tmpDir, 'statement.pdf');
  const outPrefix = path.join(tmpDir, 'page');

  try {
    await fs.writeFile(pdfPath, buffer);
    // Render up to 15 pages at 200 DPI as PNGs
    await execFileAsync('pdftoppm', ['-png', '-r', '200', '-l', '15', pdfPath, outPrefix], {
      timeout: 45000,
    });

    const files = (await fs.readdir(tmpDir))
      .filter((f) => f.startsWith('page-') && f.endsWith('.png'))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

    if (!files.length) {
      throw new Error('Could not render PDF pages for OCR.');
    }

    const pagesText = [];
    for (let i = 0; i < files.length; i++) {
      const imgPath = path.join(tmpDir, files[i]);
      const { stdout } = await execFileAsync(
        'tesseract',
        [imgPath, 'stdout', '--psm', '6', '-l', 'eng'],
        { timeout: 30000, maxBuffer: 10 * 1024 * 1024 }
      );
      pagesText.push(`--- PAGE ${i + 1} ---\n${(stdout || '').trim()}`);
    }

    return {
      text: pagesText.join('\n'),
      method: 'tesseract-ocr',
    };
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

export async function extractPdfText(buffer) {
  const primary = await extractTextWithPdfJs(buffer);
  const alphaCount = (primary.text.replace(/--- PAGE \d+ ---/g, '').match(/[a-zA-Z0-9]/g) || []).length;

  if (alphaCount >= 40) {
    return primary;
  }

  // Fallback for scanned / image-only PDFs:
  // On macOS try Apple Vision first, then Tesseract; on Linux/Docker run Tesseract directly.
  const ocrAttempts =
    process.platform === 'darwin'
      ? [extractTextWithMacVision, extractTextWithTesseract]
      : [extractTextWithTesseract];

  for (const runOcr of ocrAttempts) {
    try {
      const ocr = await runOcr(buffer);
      const ocrAlpha = (ocr.text.replace(/--- PAGE \d+ ---/g, '').match(/[a-zA-Z0-9]/g) || []).length;
      if (ocrAlpha > alphaCount) {
        return {
          text: ocr.text,
          pageCount: primary.pageCount,
          method: ocr.method,
        };
      }
    } catch (err) {
      console.warn(`OCR fallback (${runOcr.name}) failed:`, err.message);
    }
  }

  return primary;
}

const MONTH_MAP = {
  jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
  jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12',
};

function parseDateToken(raw) {
  const s = raw.trim();
  // YYYY-MM-DD, YYYY/MM/DD, YYYY.MM.DD
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;

  // DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY, DD/MM/YY
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (m) {
    const y = m[3].length === 2 ? `20${m[3]}` : m[3];
    return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  }

  // DD-MMM-YYYY, DD MMM YYYY, DD-MMM-YY, DD MMM YY
  m = s.match(/^(\d{1,2})[-\s/]([A-Za-z]{3})[-\s/](\d{2,4})$/);
  if (m) {
    const mon = MONTH_MAP[m[2].toLowerCase()];
    if (mon) {
      const y = m[3].length === 2 ? `20${m[3]}` : m[3];
      return `${y}-${mon}-${m[1].padStart(2, '0')}`;
    }
  }

  // MMM DD, YYYY (e.g. Oct 04, 2026)
  m = s.match(/^([A-Za-z]{3})\s+(\d{1,2}),?\s+(\d{2,4})$/);
  if (m) {
    const mon = MONTH_MAP[m[1].toLowerCase()];
    if (mon) {
      const y = m[3].length === 2 ? `20${m[3]}` : m[3];
      return `${y}-${mon}-${m[2].padStart(2, '0')}`;
    }
  }

  return null;
}

const PAGE_BOILERPLATE_REGEX =
  /^(---\s*page\s+\d+\s*---|page\s+\d+\s*(of|\/)\s*\d+|statement\s+of\s+account|account\s+(number|name|type|summary)|trans\.?\s*date|value\s*date|posting\s*date|opening\s*balance|closing\s*balance|brought\s*forward|carried\s*forward|total\s+(debits|credits)|currency\s*:|branch\s*:|printed\s+on)/i;

/**
 * Multi-line aware PDF statement parser.
 * Bank statements frequently wrap narrations across 2–4 lines (e.g. line 1 has
 * "04-Dec-2026  VISA POS PURCHASE  155.00  12,430.50" and line 2 has
 * "NETFLIX AT NETFLIX.COM AMSTERDAM"). This stitches continuation lines into the
 * transaction's full narration so merchants are never lost.
 */
export function parseTransactionsFromText(text) {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const dateRegex =
    /^(\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}|\d{1,2}[-\s/][A-Za-z]{3}[-\s/]\d{2,4}|[A-Za-z]{3}\s+\d{1,2},?\s+\d{2,4})\b/;

  const amountRegex =
    /(?:(?:GH[S₵]|USD|EUR|GBP|NGN|KES|KSh|ZAR|CAD|AUD|INR|JPY|AED|CA\$|A\$|[$€£₦₵₹¥])\s*)?-?\d{1,3}(?:,\d{3})*\.\d{2}\b/gi;

  // Step 1: Group lines into transaction blocks starting on each date line
  const blocks = [];
  let current = null;

  for (const line of lines) {
    if (PAGE_BOILERPLATE_REGEX.test(line)) {
      current = null;
      continue;
    }

    const dm = line.match(dateRegex);
    if (dm) {
      const date = parseDateToken(dm[1]);
      if (date) {
        if (current) blocks.push(current);
        const rest = line.slice(dm[0].length).trim();
        // Strip optional second value-date right after trans-date
        const afterValDate = rest.replace(dateRegex, '').trim();
        current = { date, lines: [afterValDate] };
        continue;
      }
    }

    // Continuation line belonging to the current transaction
    if (current && current.lines.length < 6) {
      current.lines.push(line);
    }
  }
  if (current) blocks.push(current);

  // Step 2: Parse each multi-line block into { date, narration, amount }
  const txns = [];
  for (const block of blocks) {
    const joined = block.lines.join(' ').replace(/\s+/g, ' ').trim();
    if (!joined) continue;

    // Skip non-debit / non-trackable lines (credits, refunds, reversals, balances)
    if (
      /\b(opening\s+balance|closing\s+balance|brought\s+forward|carried\s+forward|salary|credit\s+interest|pos\s+refund|refund|reversal|reversed)\b/i.test(
        joined
      )
    ) {
      continue;
    }
    if (/\b(CR|CREDIT)\b/.test(joined) && !/\b(DR|DEBIT)\b/.test(joined)) {
      continue;
    }

    const amountMatches = [...joined.matchAll(amountRegex)];
    if (!amountMatches.length) continue;

    // Extract clean narration by removing monetary amounts from the stitched lines
    const narrationParts = [];
    for (const ln of block.lines) {
      const cleaned = ln
        .replace(amountRegex, ' ')
        .replace(/\b(DR|CR)\b/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (cleaned) narrationParts.push(cleaned);
    }
    const narration = narrationParts.join(' — ').trim();
    if (!narration || narration.length < 2) continue;

    // First monetary number is the transaction amount (last is typically running balance)
    const rawAmt = amountMatches[0][0].replace(
      /GH[S₵]|USD|EUR|GBP|NGN|KES|KSh|ZAR|CAD|AUD|INR|JPY|AED|CA\$|A\$|[$€£₦₵₹¥,\s]/gi,
      ''
    );
    const amount = Math.abs(parseFloat(rawAmt));
    if (!Number.isFinite(amount) || amount <= 0) continue;

    txns.push({ date: block.date, narration, amount });
  }

  return txns;
}
