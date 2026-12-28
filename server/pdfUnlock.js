import { createRequire } from 'node:module';
import createModule from '@neslinesli93/qpdf-wasm';

const require = createRequire(import.meta.url);
const wasmPath = require.resolve('@neslinesli93/qpdf-wasm/dist/qpdf.wasm');

export class PdfPasswordError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'PdfPasswordError';
    this.code = code;
  }
}

async function runQpdf(inputBuffer, args) {
  const qpdf = await createModule({
    locateFile: () => wasmPath,
    noInitialRun: true,
  });

  const inFile = '/input.pdf';
  const outFile = '/output.pdf';
  qpdf.FS.writeFile(inFile, new Uint8Array(inputBuffer));

  let exitCode = 0;
  try {
    const rc = qpdf.callMain(
      args.map((a) => (a === '__IN__' ? inFile : a === '__OUT__' ? outFile : a))
    );
    if (typeof rc === 'number') exitCode = rc;
  } catch (err) {
    exitCode = typeof err?.status === 'number' ? err.status : 2;
  }

  let outputBuffer = null;
  try {
    outputBuffer = Buffer.from(qpdf.FS.readFile(outFile));
  } catch {
    outputBuffer = null;
  }

  return { exitCode, outputBuffer };
}

function pdfHasEncryptDict(buffer) {
  // Standard PDF trailer/xref dictionary contains "/Encrypt" when encrypted
  return buffer.includes(Buffer.from('/Encrypt'));
}

/**
 * Checks whether a PDF is encrypted and, if so, decrypts it using `password`.
 * - Unencrypted PDFs (or owner-password-only PDFs with empty user password) are returned unlocked.
 * - Password-protected PDFs without a password throw PdfPasswordError('PDF_PASSWORD_REQUIRED').
 * - Wrong passwords throw PdfPasswordError('PDF_INVALID_PASSWORD').
 */
export async function ensureUnlockedPdf(buffer, password = '') {
  const header = buffer.subarray(0, 1024).toString('latin1');
  if (!header.includes('%PDF-')) {
    throw new Error('The uploaded file does not appear to be a valid PDF document.');
  }

  const isEncrypted = pdfHasEncryptDict(buffer);
  const args = password
    ? [`--password=${password}`, '--decrypt', '__IN__', '__OUT__']
    : ['--decrypt', '__IN__', '__OUT__'];

  const result = await runQpdf(buffer, args);

  // Exit code 0 = success, exit code 3 = succeeded with warnings (common on bank PDFs)
  if ((result.exitCode === 0 || result.exitCode === 3) && result.outputBuffer?.length > 0) {
    return {
      buffer: result.outputBuffer,
      wasEncrypted: isEncrypted,
    };
  }

  if (isEncrypted) {
    if (!password) {
      throw new PdfPasswordError(
        'PDF_PASSWORD_REQUIRED',
        'This PDF statement is password-protected. Enter the PDF password to unlock and scan it.'
      );
    }
    throw new PdfPasswordError(
      'PDF_INVALID_PASSWORD',
      'Incorrect PDF password. Please double-check and try again.'
    );
  }

  // Non-encrypted PDF that qpdf couldn't rewrite: pass original buffer through to Gemini
  return {
    buffer,
    wasEncrypted: false,
  };
}
