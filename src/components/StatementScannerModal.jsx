import React, { useMemo, useRef, useState } from 'react';
import {
  X,
  UploadCloud,
  FileSpreadsheet,
  FileText,
  Sparkles,
  Check,
  ChevronDown,
  ChevronUp,
  AlertCircle,
  Download,
  Calendar,
  Lock,
  Eye,
  EyeOff,
  Clock,
  TrendingUp,
  Copy,
  ShieldCheck,
} from 'lucide-react';
import {
  CATEGORIES,
  CATEGORY_STYLES,
  CURRENCIES,
  convertAmount,
  formatCurrency,
  formatShortDate,
  toMonthlyAmount,
} from '../lib/format.js';
import BrandLogo from './BrandLogo.jsx';

const SCAN_STEPS = [
  'Unlocking & reading bank statement locally',
  'Extracting debit transactions (PDF text / Vision OCR)',
  'Identifying likely & possible subscriptions',
  'Checking for price changes & duplicates',
];

function formatResetTime(isoDate) {
  if (!isoDate) return 'in 24 hours';
  const ms = new Date(isoDate).getTime() - Date.now();
  if (ms <= 0) return 'shortly';
  const totalMinutes = Math.ceil(ms / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours > 0) return `in ${hours}h ${mins}m`;
  return `in ${mins}m`;
}

export default function StatementScannerModal({
  open,
  onClose,
  onImport,
  currency = 'USD',
  fxRates,
  scanQuota = null,
  lastScanMeta = null,
  onQuotaUpdate,
}) {
  const fileInputRef = useRef(null);
  const [dragActive, setDragActive] = useState(false);
  const [stage, setStage] = useState('upload'); // upload | password | scanning | review
  const [activeStepIdx, setActiveStepIdx] = useState(0);
  const [fileName, setFileName] = useState('');
  const [pendingFile, setPendingFile] = useState(null);
  const [pdfPassword, setPdfPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState(null);
  const [scanResult, setScanResult] = useState(null);
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [drafts, setDrafts] = useState([]);
  const [reviewFilter, setReviewFilter] = useState('recommended'); // recommended | all
  const [expandedEvidence, setExpandedEvidence] = useState(new Set());

  const selectedMonthlyTotal = useMemo(() => {
    return drafts
      .filter((d) => selectedIds.has(d._tempId))
      .reduce((sum, d) => {
        const monthly = toMonthlyAmount(d.amount, d.cadence);
        return sum + convertAmount(monthly, d.currency || currency, currency, fxRates);
      }, 0);
  }, [drafts, selectedIds, currency, fxRates]);

  if (!open) return null;

  const limitReached = scanQuota && scanQuota.remaining <= 0;

  function resetModal() {
    setStage('upload');
    setActiveStepIdx(0);
    setFileName('');
    setPendingFile(null);
    setPdfPassword('');
    setShowPassword(false);
    setError(null);
    setScanResult(null);
    setSelectedIds(new Set());
    setDrafts([]);
    setExpandedEvidence(new Set());
  }

  function handleClose() {
    resetModal();
    onClose();
  }

  function startProgressTicker() {
    setActiveStepIdx(0);
    let idx = 0;
    const timer = setInterval(() => {
      idx = Math.min(idx + 1, SCAN_STEPS.length - 1);
      setActiveStepIdx(idx);
    }, 650);
    return () => clearInterval(timer);
  }

  function hydrateReview(data) {
    const subs = (data.subscriptions || []).map((s, idx) => ({
      ...s,
      currency: s.currency || currency,
      _tempId: `scan-${Date.now()}-${idx}`,
    }));
    const recommendedIds = subs.filter((s) => s.recommended !== false).map((s) => s._tempId);
    setScanResult(data);
    setDrafts(subs);
    setSelectedIds(new Set(recommendedIds));
    setReviewFilter(recommendedIds.length > 0 ? 'recommended' : 'all');
    setStage('review');
  }

  async function processFile(file, password = '') {
    if (!file || limitReached) return;
    setError(null);
    setFileName(file.name);
    setPendingFile(file);
    setStage('scanning');
    const stopTicker = startProgressTicker();

    try {
      const formData = new FormData();
      formData.append('statement', file);
      if (password) formData.append('password', password);

      const res = await fetch('/api/analyze-statement', {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();
      stopTicker();

      if (data.scanQuota && onQuotaUpdate) {
        onQuotaUpdate(data.scanQuota);
      }

      if (!res.ok) {
        if (data.code === 'PDF_PASSWORD_REQUIRED' || data.code === 'PDF_INVALID_PASSWORD') {
          setStage('password');
          setError(data.code === 'PDF_INVALID_PASSWORD' ? data.error : null);
          return;
        }
        setStage('upload');
        setError(data.error || 'Could not parse statement.');
        return;
      }

      setPdfPassword('');
      hydrateReview(data);
    } catch (err) {
      stopTicker();
      setStage('upload');
      setError(err.message || 'Network error while analyzing statement.');
    }
  }

  async function runSampleScan() {
    setError(null);
    setFileName('subspulse-statement-sample.csv');
    setStage('scanning');
    const stopTicker = startProgressTicker();

    try {
      const res = await fetch('/api/analyze-sample', { method: 'POST' });
      const data = await res.json();
      stopTicker();

      if (!res.ok) {
        setStage('upload');
        setError(data.error || 'Could not run sample scan.');
        return;
      }
      hydrateReview(data);
    } catch (err) {
      stopTicker();
      setStage('upload');
      setError(err.message || 'Could not connect to the parser server.');
    }
  }

  function toggleSelect(id) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleEvidence(id) {
    setExpandedEvidence((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function updateDraft(id, patch) {
    setDrafts((prev) => prev.map((d) => (d._tempId === id ? { ...d, ...patch } : d)));
  }

  function handleConfirmImport() {
    const chosen = drafts
      .filter((d) => selectedIds.has(d._tempId))
      .map(({ _tempId, priceChange, isDuplicate, existingMatch, ...rest }) => ({
        ...rest,
        amount: Math.max(0.01, Number(rest.amount) || 0),
        currency: rest.currency || currency,
        id: `sub-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        status: 'active',
        source: scanResult?.aiModelUsed ? 'ai-ocr' : 'statement-scan',
      }));
    onImport(chosen, scanResult?.statementPeriod || null);
    handleClose();
  }

  const priceHikeCount = drafts.filter((d) => d.priceChange && d.priceChange.diff > 0).length;
  const duplicateCount = drafts.filter((d) => d.isDuplicate).length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
      <div className="w-full max-w-3xl max-h-[90vh] flex flex-col rounded-2xl border border-white/[0.1] bg-[#0F131C] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/[0.08]">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-zinc-100">
                Statement Scanner
              </h2>
              <p className="text-xs text-zinc-400">
                {lastScanMeta
                  ? `Last scan: ${lastScanMeta.bankName} (${lastScanMeta.start} → ${lastScanMeta.end})`
                  : 'Upload a bank or card statement (PDF or spreadsheet) to detect recurring subscriptions'}
              </p>
            </div>
          </div>
          <button
            onClick={handleClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6">
          {stage === 'upload' && (
            <div className="space-y-5">
              {/* Daily Quota status banner */}
              {scanQuota && (
                <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-white/[0.03] border border-white/[0.07]">
                  <div className="flex items-center gap-2 text-xs text-zinc-300">
                    <Clock className={`w-4 h-4 ${limitReached ? 'text-amber-400' : 'text-emerald-400'}`} />
                    <span>
                      Daily statement scan quota ({scanQuota.limit} per 24 hours)
                    </span>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-1 rounded-full border ${
                      limitReached
                        ? 'bg-amber-500/10 text-amber-300 border-amber-500/30'
                        : 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25'
                    }`}
                  >
                    {limitReached
                      ? `Limit reached · resets ${formatResetTime(scanQuota.nextAvailableAt)}`
                      : `${scanQuota.remaining} of ${scanQuota.limit} daily scan left`}
                  </span>
                </div>
              )}

              {limitReached && (
                <div className="flex items-start gap-3 p-4 rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-200 text-xs">
                  <Clock className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
                  <div className="space-y-1">
                    <p className="font-semibold text-amber-100">
                      Daily statement scan limit reached ({scanQuota.limit} per 24 hours)
                    </p>
                    <p className="text-amber-200/80">
                      Each account is limited to {scanQuota.limit} statement upload per day. Your next scan unlocks {formatResetTime(scanQuota.nextAvailableAt)}. You can still add subscriptions manually or test the sample statement below.
                    </p>
                  </div>
                </div>
              )}

              {error && (
                <div className="flex items-start gap-3 p-4 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-200 text-xs">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
                  <p>{error}</p>
                </div>
              )}

              {/* Dropzone */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  if (!limitReached) setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragActive(false);
                  if (limitReached) return;
                  const file = e.dataTransfer.files?.[0];
                  if (file) processFile(file);
                }}
                onClick={() => {
                  if (!limitReached) fileInputRef.current?.click();
                }}
                className={`group relative rounded-2xl border-2 border-dashed p-10 text-center transition-all ${
                  limitReached
                    ? 'border-white/[0.08] bg-white/[0.01] opacity-50 cursor-not-allowed'
                    : dragActive
                    ? 'border-emerald-400 bg-emerald-500/10 cursor-pointer'
                    : 'border-white/[0.12] bg-white/[0.02] hover:border-emerald-500/50 hover:bg-white/[0.04] cursor-pointer'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  disabled={limitReached}
                  accept=".pdf,.csv,.xlsx,.xls,.ods"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) processFile(file);
                    e.target.value = '';
                  }}
                />
                <div className="mx-auto w-14 h-14 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-center text-emerald-400 mb-4 group-hover:scale-105 transition-transform">
                  <UploadCloud className="w-7 h-7" />
                </div>
                <p className="text-sm font-semibold text-zinc-100">
                  {limitReached ? (
                    'Daily scan limit reached'
                  ) : (
                    <>
                      Drop your bank statement here, or <span className="text-emerald-400">browse</span>
                    </>
                  )}
                </p>
                <p className="text-xs text-zinc-400 mt-1.5 max-w-md mx-auto">
                  Works on any period (1 week, 1 month, 3 months) from any bank or card provider in your selected currency ({currency}).
                </p>
                <div className="flex items-center justify-center gap-3 mt-5">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white/[0.05] text-[11px] text-zinc-300 border border-white/[0.07]">
                    <FileText className="w-3.5 h-3.5 text-rose-400" />
                    PDF (OCR)
                  </span>
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white/[0.05] text-[11px] text-zinc-300 border border-white/[0.07]">
                    <Lock className="w-3.5 h-3.5 text-amber-400" />
                    Passworded PDF
                  </span>
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white/[0.05] text-[11px] text-zinc-300 border border-white/[0.07]">
                    <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
                    XLSX / XLS / CSV
                  </span>
                </div>
              </div>

              {/* Privacy Note */}
              <div className="flex items-start gap-2.5 px-3.5 py-2.5 rounded-xl bg-white/[0.025] border border-white/[0.06] text-[11px] text-zinc-400 leading-relaxed">
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <span>
                  <strong className="text-zinc-200">Privacy-first:</strong> Your statement file and PDF password are processed in memory and immediately discarded—only the subscriptions you choose to import are saved.
                </span>
              </div>

              {/* Sample Statement CTA */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/[0.07]">
                <div className="text-xs text-zinc-400">
                  Want to test the recurring detector without using your daily scan?
                </div>
                <div className="flex items-center gap-2.5">
                  <a
                    href="/api/sample-statement"
                    download="subspulse-statement-sample.csv"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-zinc-300 bg-white/[0.05] hover:bg-white/[0.09] border border-white/[0.08] transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download Sample CSV
                  </a>
                  <button
                    type="button"
                    onClick={runSampleScan}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold text-zinc-950 bg-emerald-400 hover:bg-emerald-300 transition-colors cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Scan Sample Statement
                  </button>
                </div>
              </div>
            </div>
          )}

          {stage === 'password' && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!pdfPassword.trim() || !pendingFile) return;
                processFile(pendingFile, pdfPassword);
              }}
              className="py-6 max-w-md mx-auto space-y-5"
            >
              <div className="text-center space-y-2">
                <div className="mx-auto w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
                  <Lock className="w-6 h-6" />
                </div>
                <h3 className="text-base font-semibold text-zinc-100">
                  Unlock Password-Protected PDF
                </h3>
                <p className="text-xs text-zinc-400">
                  <span className="font-mono-num text-zinc-200">{fileName}</span> is encrypted. Bank statements usually use your account number, ID number, or date of birth.
                </p>
              </div>

              {error && (
                <div className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-200 text-xs">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
                  <span>{error}</span>
                </div>
              )}

              <div>
                <label htmlFor="pdfPasswordInput" className="block text-xs text-zinc-400 mb-1.5">
                  PDF Password
                </label>
                <div className="relative">
                  <input
                    id="pdfPasswordInput"
                    type={showPassword ? 'text' : 'password'}
                    autoFocus
                    required
                    value={pdfPassword}
                    onChange={(e) => setPdfPassword(e.target.value)}
                    placeholder="Enter statement password"
                    className="w-full pl-3.5 pr-10 py-2.5 text-sm rounded-xl bg-[#090B10] border border-white/[0.12] text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-emerald-400"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-zinc-400 hover:text-zinc-200 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <p className="text-[11px] text-zinc-500 mt-1.5">
                  Decrypted in memory — your password is never saved, and failed unlocks do not count against your daily scan limit.
                </p>
              </div>

              <div className="flex items-center justify-between pt-1">
                <button
                  type="button"
                  onClick={resetModal}
                  className="px-3.5 py-2 rounded-xl text-xs font-medium text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] cursor-pointer"
                >
                  Choose another file
                </button>
                <button
                  type="submit"
                  disabled={!pdfPassword.trim()}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold bg-emerald-400 hover:bg-emerald-300 disabled:opacity-40 text-zinc-950 transition-colors cursor-pointer"
                >
                  <Lock className="w-3.5 h-3.5" />
                  Unlock &amp; Scan
                </button>
              </div>
            </form>
          )}

          {stage === 'scanning' && (
            <div className="py-10 max-w-md mx-auto space-y-6">
              <div className="text-center space-y-2">
                <div className="mx-auto w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center">
                  <Sparkles className="w-6 h-6 text-emerald-400 animate-pulse" />
                </div>
                <h3 className="text-base font-semibold text-zinc-100">
                  Analyzing {fileName}
                </h3>
                <p className="text-xs text-zinc-400">
                  Identifying recurring subscriptions and filtering out one-off spending...
                </p>
              </div>

              <div className="space-y-3">
                {SCAN_STEPS.map((label, idx) => {
                  const done = idx < activeStepIdx;
                  const current = idx === activeStepIdx;
                  return (
                    <div
                      key={label}
                      className={`flex items-center gap-3 px-4 py-3 rounded-xl border transition-all ${
                        current
                          ? 'bg-emerald-500/10 border-emerald-500/30 text-zinc-100'
                          : done
                          ? 'bg-white/[0.02] border-white/[0.06] text-zinc-300'
                          : 'bg-transparent border-white/[0.04] text-zinc-500'
                      }`}
                    >
                      <div
                        className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] shrink-0 ${
                          done
                            ? 'bg-emerald-500 text-zinc-950'
                            : current
                            ? 'border-2 border-emerald-400 border-t-transparent animate-spin'
                            : 'border border-zinc-700'
                        }`}
                      >
                        {done && <Check className="w-3 h-3 stroke-[3]" />}
                      </div>
                      <span className="text-xs font-medium">{label}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {stage === 'review' && scanResult && (
            <div className="space-y-5">
              {/* Summary Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-xl bg-white/[0.03] border border-white/[0.07] p-3">
                  <div className="text-[11px] text-zinc-400">Statement Period</div>
                  <div className="text-xs font-semibold text-zinc-100 mt-1 flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    {scanResult.statementPeriod?.monthsCovered || 1} month{scanResult.statementPeriod?.monthsCovered === 1 ? '' : 's'}
                  </div>
                </div>
                <div className="rounded-xl bg-white/[0.03] border border-white/[0.07] p-3">
                  <div className="text-[11px] text-zinc-400">Transactions Scanned</div>
                  <div className="text-sm font-semibold font-mono-num text-zinc-100 mt-0.5">
                    {scanResult.totalTransactionsScanned || 0}
                  </div>
                </div>
                <div className="rounded-xl bg-white/[0.03] border border-white/[0.07] p-3">
                  <div className="text-[11px] text-zinc-400">Likely / Total Candidates</div>
                  <div className="text-sm font-semibold font-mono-num text-emerald-400 mt-0.5">
                    {drafts.filter((d) => d.likelihood === 'high').length}{' '}
                    <span className="text-zinc-500 text-xs font-normal">/ {drafts.length}</span>
                  </div>
                </div>
                <div className="rounded-xl bg-white/[0.03] border border-white/[0.07] p-3">
                  <div className="text-[11px] text-zinc-400">Source</div>
                  <div className="text-xs font-semibold text-zinc-200 mt-1 truncate">
                    {scanResult.extractionMethod === 'macos-vision-ocr' ||
                    scanResult.extractionMethod === 'tesseract-ocr'
                      ? 'PDF (OCR)'
                      : scanResult.extractionMethod === 'pdfjs-text'
                      ? 'PDF Statement'
                      : 'Spreadsheet'}
                  </div>
                </div>
              </div>

              {(priceHikeCount > 0 || duplicateCount > 0) && (
                <div className="flex flex-wrap items-center gap-3 px-4 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-200 text-xs">
                  <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
                  <span>
                    {priceHikeCount > 0 &&
                      `${priceHikeCount} price increase${priceHikeCount === 1 ? '' : 's'} detected vs. your tracked subscriptions. `}
                    {duplicateCount > 0 &&
                      `${duplicateCount} potential duplicate charge${duplicateCount === 1 ? '' : 's'} flagged.`}
                  </span>
                </div>
              )}

              {scanResult.warning && (
                <div className="px-4 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-200 text-xs">
                  {scanResult.warning}
                </div>
              )}

              {drafts.length === 0 ? (
                <div className="py-10 text-center space-y-2">
                  <p className="text-sm font-medium text-zinc-200">
                    No debit transactions could be read from this statement.
                  </p>
                  <p className="text-xs text-zinc-400">
                    Try a different export format (CSV/XLSX) or check that the PDF contains transaction lines.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400 px-1">
                    <div className="inline-flex items-center gap-1 bg-[#090B10] p-1 rounded-lg border border-white/[0.07]">
                      <button
                        type="button"
                        onClick={() => setReviewFilter('recommended')}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                          reviewFilter === 'recommended'
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        Likely Subscriptions ({drafts.filter((d) => d.likelihood === 'high').length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setReviewFilter('all')}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                          reviewFilter === 'all'
                            ? 'bg-white/[0.1] text-zinc-100'
                            : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        All Candidates ({drafts.length})
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const visible =
                          reviewFilter === 'recommended'
                            ? drafts.filter((d) => d.likelihood === 'high')
                            : drafts;
                        const allVisibleSelected = visible.every((d) => selectedIds.has(d._tempId));
                        setSelectedIds((prev) => {
                          const next = new Set(prev);
                          for (const d of visible) {
                            if (allVisibleSelected) next.delete(d._tempId);
                            else next.add(d._tempId);
                          }
                          return next;
                        });
                      }}
                      className="text-emerald-400 hover:text-emerald-300 font-medium cursor-pointer"
                    >
                      Toggle visible
                    </button>
                  </div>

                  {(reviewFilter === 'recommended'
                    ? drafts.filter((d) => d.likelihood === 'high')
                    : drafts
                  ).map((sub) => {
                    const checked = selectedIds.has(sub._tempId);
                    const expanded = expandedEvidence.has(sub._tempId);
                    const catStyle = CATEGORY_STYLES[sub.category] || CATEGORY_STYLES.Other;

                    return (
                      <div
                        key={sub._tempId}
                        className={`rounded-xl border transition-all ${
                          checked
                            ? 'bg-white/[0.04] border-emerald-500/35'
                            : 'bg-white/[0.015] border-white/[0.06] opacity-60'
                        }`}
                      >
                        <div className="p-3.5 flex flex-wrap items-center gap-3">
                          <button
                            type="button"
                            onClick={() => toggleSelect(sub._tempId)}
                            className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                              checked
                                ? 'bg-emerald-500 text-zinc-950'
                                : 'border border-zinc-600 bg-transparent'
                            }`}
                          >
                            {checked && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                          </button>

                          <BrandLogo name={sub.name} category={sub.category} size="md" />

                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <input
                                value={sub.name}
                                onChange={(e) => updateDraft(sub._tempId, { name: e.target.value })}
                                className="bg-transparent text-sm font-semibold text-zinc-100 focus:outline-none focus:bg-white/[0.06] rounded px-1 -ml-1 min-w-[120px]"
                              />
                              <span
                                className={`text-[10px] font-medium px-2 py-0.5 rounded-full border ${catStyle.bg} ${catStyle.text} ${catStyle.border}`}
                              >
                                {sub.category}
                              </span>
                              <span
                                className={`text-[10px] font-mono-num px-2 py-0.5 rounded-full border ${
                                  sub.likelihood === 'high'
                                    ? 'bg-emerald-500/12 text-emerald-300 border-emerald-500/25'
                                    : sub.likelihood === 'possible'
                                    ? 'bg-amber-500/12 text-amber-300 border-amber-500/25'
                                    : 'bg-zinc-700/40 text-zinc-400 border-zinc-600/40'
                                }`}
                              >
                                {sub.likelihood === 'high'
                                  ? `Likely · ${sub.occurrencesCount}x`
                                  : sub.likelihood === 'possible'
                                  ? `Possible · ${sub.occurrencesCount}x`
                                  : `1-off · ${sub.occurrencesCount}x`}
                              </span>
                              {sub.priceChange && (
                                <span
                                  className={`inline-flex items-center gap-1 text-[10px] font-mono-num px-2 py-0.5 rounded-full border ${
                                    sub.priceChange.diff > 0
                                      ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                                      : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                                  }`}
                                  title={`Previously ${formatCurrency(sub.priceChange.previousAmount, sub.priceChange.currency)}`}
                                >
                                  <TrendingUp className="w-2.5 h-2.5" />
                                  {sub.priceChange.diff > 0 ? '+' : ''}
                                  {sub.priceChange.pctChange}%
                                </span>
                              )}
                              {sub.isDuplicate && (
                                <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">
                                  <Copy className="w-2.5 h-2.5" />
                                  Duplicate
                                </span>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 mt-1 text-[11px] text-zinc-400">
                              <span>Next: {formatShortDate(sub.nextBillingDate)}</span>
                              {sub.evidence?.length > 0 && (
                                <>
                                  <span>·</span>
                                  <button
                                    type="button"
                                    onClick={() => toggleEvidence(sub._tempId)}
                                    className="inline-flex items-center gap-1 text-emerald-400 hover:text-emerald-300 cursor-pointer"
                                  >
                                    {expanded ? 'Hide evidence' : `View ${sub.evidence.length} matched charges`}
                                    {expanded ? (
                                      <ChevronUp className="w-3 h-3" />
                                    ) : (
                                      <ChevronDown className="w-3 h-3" />
                                    )}
                                  </button>
                                </>
                              )}
                            </div>
                          </div>

                          {/* Inline editable Category, Currency, Amount, Cadence */}
                          <div className="flex flex-wrap items-center gap-1.5 shrink-0 ml-auto">
                            <select
                              aria-label="Category"
                              value={sub.category}
                              onChange={(e) => updateDraft(sub._tempId, { category: e.target.value })}
                              className="text-[11px] bg-[#090B10] border border-white/[0.08] rounded-lg px-2 py-1.5 text-zinc-300 focus:outline-none focus:border-emerald-500"
                            >
                              {CATEGORIES.map((c) => (
                                <option key={c} value={c}>
                                  {c}
                                </option>
                              ))}
                            </select>

                            <select
                              aria-label="Currency"
                              value={sub.currency || currency}
                              onChange={(e) => updateDraft(sub._tempId, { currency: e.target.value })}
                              className="text-[11px] font-mono-num bg-[#090B10] border border-white/[0.08] rounded-lg px-1.5 py-1.5 text-zinc-300 focus:outline-none focus:border-emerald-500"
                            >
                              {CURRENCIES.map((c) => (
                                <option key={c.code} value={c.code}>
                                  {c.code}
                                </option>
                              ))}
                            </select>

                            <input
                              aria-label="Amount"
                              type="number"
                              step="0.01"
                              min="0.01"
                              value={sub.amount}
                              onChange={(e) =>
                                updateDraft(sub._tempId, {
                                  amount: parseFloat(e.target.value) || 0,
                                })
                              }
                              className="w-20 text-right text-xs font-semibold font-mono-num bg-[#090B10] border border-white/[0.08] rounded-lg px-2 py-1.5 text-zinc-100 focus:outline-none focus:border-emerald-500"
                            />

                            <select
                              aria-label="Billing cycle"
                              value={sub.cadence}
                              onChange={(e) => updateDraft(sub._tempId, { cadence: e.target.value })}
                              className="text-[11px] bg-[#090B10] border border-white/[0.08] rounded-lg px-2 py-1.5 text-zinc-300 focus:outline-none focus:border-emerald-500"
                            >
                              <option value="weekly">/wk</option>
                              <option value="monthly">/mo</option>
                              <option value="quarterly">/qtr</option>
                              <option value="annual">/yr</option>
                            </select>
                          </div>
                        </div>

                        {expanded && sub.evidence?.length > 0 && (
                          <div className="px-4 pb-3.5 pt-1 border-t border-white/[0.06] bg-black/20 rounded-b-xl">
                            <div className="text-[10px] uppercase tracking-wider text-zinc-500 mb-2">
                              Matched Statement Lines
                            </div>
                            <div className="space-y-1.5">
                              {sub.evidence.map((ev, i) => (
                                <div
                                  key={i}
                                  className="flex items-center justify-between gap-3 text-xs font-mono-num"
                                >
                                  <span className="text-zinc-400 shrink-0">{ev.date}</span>
                                  <span className="text-zinc-300 truncate flex-1 font-sans">
                                    {ev.narration}
                                  </span>
                                  <span className="text-zinc-100 shrink-0">
                                    {formatCurrency(ev.amount, sub.currency || currency)}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        {stage === 'review' && (
          <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-t border-white/[0.08] bg-[#0B0E15]">
            <button
              type="button"
              onClick={resetModal}
              className="px-3.5 py-2 rounded-xl text-xs font-medium text-zinc-300 hover:text-zinc-100 hover:bg-white/[0.06] transition-colors cursor-pointer"
            >
              Back
            </button>
            <button
              type="button"
              disabled={selectedIds.size === 0}
              onClick={handleConfirmImport}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold bg-emerald-400 hover:bg-emerald-300 disabled:opacity-40 disabled:cursor-not-allowed text-zinc-950 transition-colors cursor-pointer"
            >
              <Check className="w-4 h-4 stroke-[2.5]" />
              <span>
                Load {selectedIds.size} Subscription{selectedIds.size === 1 ? '' : 's'}
                {selectedIds.size > 0 && (
                  <span className="font-mono-num opacity-80">
                    {' '}· {formatCurrency(selectedMonthlyTotal, currency)}/mo
                  </span>
                )}
              </span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
