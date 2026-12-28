import React, { useEffect, useMemo, useState } from 'react';
import {
  Sparkles,
  Plus,
  Search,
  CalendarClock,
  Pause,
  Play,
  Pencil,
  Trash2,
  Cpu,
  UploadCloud,
  TrendingUp,
  Layers,
  CheckCircle2,
  FileSpreadsheet,
  LogOut,
} from 'lucide-react';
import CategoryDonut from './components/CategoryDonut.jsx';
import StatementScannerModal from './components/StatementScannerModal.jsx';
import AddEditModal from './components/AddEditModal.jsx';
import SettingsModal from './components/SettingsModal.jsx';
import BrandLogo from './components/BrandLogo.jsx';
import AuthScreen from './components/AuthScreen.jsx';
import {
  CATEGORIES,
  CATEGORY_STYLES,
  cadenceLabel,
  daysUntil,
  formatGHS,
  formatShortDate,
  getInitials,
  toAnnualGHS,
  toMonthlyGHS,
} from './lib/format.js';

const OPENROUTER_KEY_STORAGE = 'cedipulse_openrouter_key';
const OPENROUTER_MODEL_STORAGE = 'cedipulse_openrouter_model';

export default function App() {
  const [user, setUser] = useState(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [subscriptions, setSubscriptions] = useState([]);
  const [lastScanMeta, setLastScanMeta] = useState(null);

  const [openRouterKey, setOpenRouterKey] = useState(
    () => localStorage.getItem(OPENROUTER_KEY_STORAGE) || ''
  );
  const [openRouterModel, setOpenRouterModel] = useState(
    () => localStorage.getItem(OPENROUTER_MODEL_STORAGE) || 'openai/gpt-4o-mini'
  );
  const [hasServerKey, setHasServerKey] = useState(false);

  const [billingView, setBillingView] = useState('monthly'); // monthly | annual
  const [statusFilter, setStatusFilter] = useState('all'); // all | active | paused
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState('amount-desc');

  const [scannerOpen, setScannerOpen] = useState(false);
  const [addEditOpen, setAddEditOpen] = useState(false);
  const [editingSub, setEditingSub] = useState(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [toast, setToast] = useState(null);

  async function loadUserData() {
    try {
      const res = await fetch('/api/subscriptions');
      if (res.status === 401) {
        setUser(null);
        return;
      }
      const data = await res.json();
      if (res.ok) {
        setSubscriptions(data.subscriptions || []);
        setLastScanMeta(data.lastScanMeta || null);
      }
    } catch {}
  }

  useEffect(() => {
    Promise.all([
      fetch('/api/health').then((r) => r.json()).catch(() => ({})),
      fetch('/api/auth/me').then((r) => (r.ok ? r.json() : { user: null })).catch(() => ({ user: null })),
    ]).then(([health, me]) => {
      setHasServerKey(Boolean(health.hasServerOpenRouterKey));
      if (health.defaultModel && !localStorage.getItem(OPENROUTER_MODEL_STORAGE)) {
        setOpenRouterModel(health.defaultModel);
      }
      if (me.user) {
        setUser(me.user);
      }
      setAuthChecked(true);
    });
  }, []);

  useEffect(() => {
    if (user) {
      loadUserData();
    } else {
      setSubscriptions([]);
      setLastScanMeta(null);
    }
  }, [user]);

  function showToast(msg) {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  }

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setUser(null);
    setSubscriptions([]);
    setLastScanMeta(null);
  }

  function handleSaveSettings({ apiKey: newKey, model: newModel }) {
    setOpenRouterKey(newKey);
    setOpenRouterModel(newModel);
    if (newKey) localStorage.setItem(OPENROUTER_KEY_STORAGE, newKey);
    else localStorage.removeItem(OPENROUTER_KEY_STORAGE);
    localStorage.setItem(OPENROUTER_MODEL_STORAGE, newModel);
    showToast(
      newKey
        ? `OpenRouter saved (${newModel}).`
        : 'OpenRouter key cleared — using local offline engine.'
    );
  }

  async function handleImport(newSubs, statementPeriod) {
    try {
      const res = await fetch('/api/subscriptions/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subscriptions: newSubs, statementPeriod }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Failed to save imported subscriptions.');
        return;
      }
      setSubscriptions(data.subscriptions || []);
      if (statementPeriod) {
        setLastScanMeta({
          ...statementPeriod,
          scannedAt: new Date().toISOString().slice(0, 10),
        });
      }
      showToast(
        data.addedCount > 0
          ? `Saved ${data.addedCount} subscription${data.addedCount === 1 ? '' : 's'} to PostgreSQL.`
          : 'Updated existing subscriptions in PostgreSQL.'
      );
    } catch {
      showToast('Network error while importing subscriptions.');
    }
  }

  async function handleSaveSub(sub) {
    try {
      const isEdit = Boolean(editingSub);
      const url = isEdit ? `/api/subscriptions/${sub.id}` : '/api/subscriptions';
      const method = isEdit ? 'PATCH' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(sub),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Could not save subscription.');
        return;
      }

      const saved = data.subscription;
      setSubscriptions((prev) =>
        isEdit ? prev.map((s) => (s.id === saved.id ? saved : s)) : [saved, ...prev]
      );
      showToast(isEdit ? `Updated ${saved.name}.` : `Added ${saved.name}.`);
      setEditingSub(null);
    } catch {
      showToast('Network error while saving subscription.');
    }
  }

  async function handleToggleStatus(id) {
    const target = subscriptions.find((s) => s.id === id);
    if (!target) return;
    const nextStatus = target.status === 'paused' ? 'active' : 'paused';
    setSubscriptions((prev) =>
      prev.map((s) => (s.id === id ? { ...s, status: nextStatus } : s))
    );
    await fetch(`/api/subscriptions/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: nextStatus }),
    }).catch(() => {});
  }

  async function handleDelete(id) {
    setSubscriptions((prev) => prev.filter((s) => s.id !== id));
    await fetch(`/api/subscriptions/${id}`, { method: 'DELETE' }).catch(() => {});
  }

  // Metrics
  const stats = useMemo(() => {
    const active = subscriptions.filter((s) => s.status !== 'paused');
    const paused = subscriptions.length - active.length;
    const monthlyTotal = active.reduce((sum, s) => sum + toMonthlyGHS(s.amount, s.cadence), 0);
    const annualTotal = active.reduce((sum, s) => sum + toAnnualGHS(s.amount, s.cadence), 0);

    const upcoming7 = active.filter((s) => {
      const d = daysUntil(s.nextBillingDate);
      return d !== null && d >= 0 && d <= 7;
    });
    const upcoming7Total = upcoming7.reduce((sum, s) => sum + s.amount, 0);

    const upcoming30 = active
      .map((s) => ({ ...s, days: daysUntil(s.nextBillingDate) }))
      .filter((s) => s.days !== null && s.days >= -2 && s.days <= 35)
      .sort((a, b) => a.days - b.days);

    return {
      activeCount: active.length,
      pausedCount: paused,
      monthlyTotal,
      annualTotal,
      upcoming7Count: upcoming7.length,
      upcoming7Total,
      upcoming30,
    };
  }, [subscriptions]);

  const filteredSubs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return subscriptions
      .filter((s) => {
        if (statusFilter === 'active' && s.status === 'paused') return false;
        if (statusFilter === 'paused' && s.status !== 'paused') return false;
        if (categoryFilter !== 'ALL' && s.category !== categoryFilter) return false;
        if (q && !s.name.toLowerCase().includes(q) && !s.category.toLowerCase().includes(q)) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'amount-desc') return toMonthlyGHS(b.amount, b.cadence) - toMonthlyGHS(a.amount, a.cadence);
        if (sortBy === 'amount-asc') return toMonthlyGHS(a.amount, a.cadence) - toMonthlyGHS(b.amount, b.cadence);
        if (sortBy === 'renewal-asc') return (a.nextBillingDate || '').localeCompare(b.nextBillingDate || '');
        if (sortBy === 'name-asc') return a.name.localeCompare(b.name);
        return 0;
      });
  }, [subscriptions, statusFilter, categoryFilter, searchQuery, sortBy]);

  const aiReady = Boolean(openRouterKey || hasServerKey);

  if (!authChecked) {
    return (
      <div className="min-h-screen bg-[#090B10] text-zinc-400 flex items-center justify-center text-xs">
        Loading CediPulse...
      </div>
    );
  }

  if (!user) {
    return <AuthScreen onAuthenticated={(u) => setUser(u)} />;
  }

  return (
    <div className="min-h-screen bg-[#090B10] text-zinc-100">
      {/* Subtle radial glow */}
      <div
        className="pointer-events-none fixed inset-x-0 top-0 h-80 opacity-40"
        style={{
          background:
            'radial-gradient(60% 100% at 50% 0%, rgba(16, 185, 129, 0.16) 0%, rgba(9, 11, 16, 0) 100%)',
        }}
      />

      {/* Top Navigation */}
      <header className="sticky top-0 z-30 border-b border-white/[0.06] bg-[#090B10]/85 backdrop-blur-md">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-emerald-400 to-teal-600 flex items-center justify-center text-zinc-950 font-bold text-sm shadow-lg shadow-emerald-500/20">
              ₵
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-base font-bold tracking-tight text-zinc-50">
                  CediPulse
                </span>
                <span className="text-[10px] font-mono-num font-semibold px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/25">
                  GHS
                </span>
              </div>
              <p className="text-[11px] text-zinc-400 hidden sm:block">
                AI Subscription Tracker for Ghanaian Cedis
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              onClick={() => setSettingsOpen(true)}
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-medium border border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.07] text-zinc-300 transition-colors cursor-pointer"
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  aiReady ? 'bg-emerald-400 shadow-[0_0_8px_#34d399]' : 'bg-sky-400'
                }`}
              />
              <span className="hidden sm:inline">
                {aiReady ? 'OpenRouter AI' : 'Local OCR'}
              </span>
              <Cpu className="w-3.5 h-3.5 sm:hidden" />
            </button>

            <button
              onClick={() => {
                setEditingSub(null);
                setAddEditOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.08] text-zinc-100 transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Add Manual</span>
            </button>

            <button
              onClick={() => setScannerOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-emerald-400 hover:bg-emerald-300 text-zinc-950 shadow-lg shadow-emerald-500/15 transition-colors cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Scan Statement
            </button>

            <button
              onClick={handleLogout}
              title={`Sign out (${user.email})`}
              className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-medium border border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.07] text-zinc-400 hover:text-zinc-100 transition-colors cursor-pointer"
            >
              <span className="hidden md:inline max-w-[100px] truncate text-zinc-300">
                {user.name}
              </span>
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="relative max-w-6xl mx-auto px-4 sm:px-6 py-7 space-y-6">
        {/* Toast */}
        {toast && (
          <div className="fixed bottom-5 right-5 z-50 flex items-center gap-2.5 px-4 py-3 rounded-xl bg-[#151B28] border border-emerald-500/35 text-xs font-medium text-zinc-100 shadow-2xl">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            {toast}
          </div>
        )}

        {subscriptions.length === 0 ? (
          /* High-craft Empty / Onboarding Hero */
          <section className="rounded-3xl border border-white/[0.08] bg-gradient-to-b from-[#121722] to-[#0D1018] p-8 sm:p-12 text-center space-y-6">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 text-xs font-medium">
              <Sparkles className="w-3.5 h-3.5" />
              PDF OCR &amp; Spreadsheet Intelligence · Ghanaian Cedis (GH₵)
            </div>

            <div className="max-w-xl mx-auto space-y-2.5">
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-zinc-50">
                Find every running subscription hiding in your bank statement.
              </h1>
              <p className="text-sm text-zinc-400 leading-relaxed">
                Upload any bank statement (PDF, passworded PDF, Excel, or CSV). CediPulse scans the debits inside, surfaces likely and possible subscriptions in GH₵, and lets you pick exactly which ones to import.
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <button
                onClick={() => setScannerOpen(true)}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-xl text-sm font-semibold bg-emerald-400 hover:bg-emerald-300 text-zinc-950 shadow-xl shadow-emerald-500/20 transition-all cursor-pointer"
              >
                <UploadCloud className="w-4 h-4" />
                Scan Bank Statement
              </button>
              <button
                onClick={() => {
                  setEditingSub(null);
                  setAddEditOpen(true);
                }}
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl text-sm font-medium bg-white/[0.05] hover:bg-white/[0.09] border border-white/[0.09] text-zinc-200 transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Add Manually
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 max-w-3xl mx-auto pt-6 text-left">
              {[
                {
                  icon: UploadCloud,
                  title: '1. Drop Any Statement',
                  desc: 'PDF (including passworded bank PDFs) or CSV/XLSX from GCB, Stanbic, Ecobank, Fidelity & MoMo — any date range.',
                },
                {
                  icon: Sparkles,
                  title: '2. Surface Candidate Subs',
                  desc: 'Extracts debits locally and flags likely subscriptions plus other possible charges (with optional OpenRouter AI cleanup).',
                },
                {
                  icon: CalendarClock,
                  title: '3. Select & Track Renewals',
                  desc: 'Pick exactly which subscriptions to import, edit amounts or cycles, and track upcoming GH₵ renewals.',
                },
              ].map((item) => (
                <div
                  key={item.title}
                  className="rounded-2xl border border-white/[0.06] bg-white/[0.02] p-4 space-y-2"
                >
                  <item.icon className="w-4 h-4 text-emerald-400" />
                  <h3 className="text-xs font-semibold text-zinc-100">{item.title}</h3>
                  <p className="text-xs text-zinc-400 leading-relaxed">{item.desc}</p>
                </div>
              ))}
            </div>
          </section>
        ) : (
          <>
            {/* KPI Strip */}
            <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {/* Primary Burn Card */}
              <div className="rounded-2xl border border-emerald-500/25 bg-gradient-to-br from-emerald-500/[0.12] via-[#11151E] to-[#11151E] p-5 flex flex-col justify-between">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-emerald-200/80">
                    {billingView === 'monthly' ? 'Monthly Subscription Burn' : 'Projected Annual Burn'}
                  </span>
                  <div className="inline-flex rounded-lg bg-black/30 p-0.5 border border-white/[0.08]">
                    <button
                      onClick={() => setBillingView('monthly')}
                      className={`px-2 py-0.5 text-[10px] font-semibold rounded-md transition-colors cursor-pointer ${
                        billingView === 'monthly'
                          ? 'bg-emerald-400 text-zinc-950'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      Mo
                    </button>
                    <button
                      onClick={() => setBillingView('annual')}
                      className={`px-2 py-0.5 text-[10px] font-semibold rounded-md transition-colors cursor-pointer ${
                        billingView === 'annual'
                          ? 'bg-emerald-400 text-zinc-950'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      Yr
                    </button>
                  </div>
                </div>
                <div className="mt-3">
                  <div className="text-2xl font-bold font-mono-num tracking-tight text-zinc-50">
                    {formatGHS(billingView === 'monthly' ? stats.monthlyTotal : stats.annualTotal)}
                  </div>
                  <div className="text-[11px] text-zinc-400 mt-1 font-mono-num">
                    {billingView === 'monthly'
                      ? `${formatGHS(stats.annualTotal)} / year`
                      : `${formatGHS(stats.monthlyTotal)} / month`}
                  </div>
                </div>
              </div>

              {/* Active Count */}
              <div className="rounded-2xl border border-white/[0.08] bg-[#11151E] p-5 flex flex-col justify-between">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-zinc-400">Running Subscriptions</span>
                  <Layers className="w-4 h-4 text-zinc-500" />
                </div>
                <div className="mt-3">
                  <div className="text-2xl font-bold font-mono-num text-zinc-50">
                    {stats.activeCount}
                  </div>
                  <div className="text-[11px] text-zinc-400 mt-1">
                    {stats.pausedCount > 0
                      ? `${stats.pausedCount} paused`
                      : 'All subscriptions active'}
                  </div>
                </div>
              </div>

              {/* Due in 7 days */}
              <div className="rounded-2xl border border-white/[0.08] bg-[#11151E] p-5 flex flex-col justify-between">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-zinc-400">Due Next 7 Days</span>
                  <CalendarClock className="w-4 h-4 text-amber-400" />
                </div>
                <div className="mt-3">
                  <div className="text-2xl font-bold font-mono-num text-zinc-50">
                    {formatGHS(stats.upcoming7Total)}
                  </div>
                  <div className="text-[11px] text-zinc-400 mt-1">
                    {stats.upcoming7Count} renewal{stats.upcoming7Count === 1 ? '' : 's'} coming up
                  </div>
                </div>
              </div>

              {/* Statement Sync */}
              <div className="rounded-2xl border border-white/[0.08] bg-[#11151E] p-5 flex flex-col justify-between">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-zinc-400">Last Statement Scan</span>
                  <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
                </div>
                <div className="mt-3">
                  {lastScanMeta ? (
                    <>
                      <div className="text-sm font-semibold text-zinc-100 truncate">
                        {lastScanMeta.bankName}
                      </div>
                      <div className="text-[11px] text-zinc-400 mt-1">
                        {lastScanMeta.monthsCovered} mo · {lastScanMeta.start} → {lastScanMeta.end}
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="text-sm font-semibold text-zinc-300">Not scanned yet</div>
                      <button
                        onClick={() => setScannerOpen(true)}
                        className="text-[11px] text-emerald-400 hover:text-emerald-300 mt-1 font-medium cursor-pointer"
                      >
                        Import 3-month statement →
                      </button>
                    </>
                  )}
                </div>
              </div>
            </section>

            {/* Analytics Row */}
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-6">
                <CategoryDonut subscriptions={subscriptions} />
              </div>

              {/* Upcoming Renewals Timeline */}
              <div className="lg:col-span-6 rounded-2xl border border-white/[0.08] bg-[#11151E] p-5 flex flex-col">
                <div className="flex items-center justify-between mb-4">
                  <div>
                    <h2 className="text-sm font-semibold text-zinc-100">Upcoming Renewals</h2>
                    <p className="text-xs text-zinc-400 mt-0.5">Next 30 days in chronological order</p>
                  </div>
                  <TrendingUp className="w-4 h-4 text-zinc-500" />
                </div>

                {stats.upcoming30.length === 0 ? (
                  <div className="flex-1 flex items-center justify-center py-10 text-xs text-zinc-500">
                    No renewals scheduled in the next 30 days.
                  </div>
                ) : (
                  <div className="space-y-2 overflow-y-auto max-h-56 pr-1">
                    {stats.upcoming30.slice(0, 6).map((sub) => {
                      const catStyle = CATEGORY_STYLES[sub.category] || CATEGORY_STYLES.Other;
                      const badgeText =
                        sub.days < 0
                          ? 'Due'
                          : sub.days === 0
                          ? 'Today'
                          : sub.days === 1
                          ? 'Tomorrow'
                          : `In ${sub.days}d`;
                      const urgent = sub.days <= 3;

                      return (
                        <div
                          key={sub.id}
                          className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl bg-white/[0.025] border border-white/[0.05] hover:border-white/[0.1] transition-colors"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <BrandLogo name={sub.name} category={sub.category} size="sm" />
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-zinc-100 truncate">
                                {sub.name}
                              </div>
                              <div className="text-[11px] text-zinc-400">
                                {formatShortDate(sub.nextBillingDate)}
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-3 shrink-0">
                            <span
                              className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                                urgent
                                  ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                                  : 'bg-white/[0.05] text-zinc-300 border border-white/[0.08]'
                              }`}
                            >
                              {badgeText}
                            </span>
                            <span className="text-xs font-semibold font-mono-num text-zinc-100 w-24 text-right">
                              {formatGHS(sub.amount)}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </section>

            {/* Subscriptions Ledger */}
            <section className="rounded-2xl border border-white/[0.08] bg-[#11151E] overflow-hidden">
              {/* Toolbar */}
              <div className="p-4 sm:p-5 border-b border-white/[0.07] flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1.5 bg-[#090B10] p-1 rounded-xl border border-white/[0.07]">
                  {[
                    { id: 'all', label: `All (${subscriptions.length})` },
                    { id: 'active', label: `Active (${stats.activeCount})` },
                    { id: 'paused', label: `Paused (${stats.pausedCount})` },
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      onClick={() => setStatusFilter(tab.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                        statusFilter === tab.id
                          ? 'bg-white/[0.1] text-zinc-50'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search subscriptions..."
                      className="pl-8 pr-3 py-1.5 text-xs rounded-xl bg-[#090B10] border border-white/[0.08] text-zinc-100 placeholder-zinc-500 w-44 sm:w-52 focus:outline-none focus:border-emerald-400"
                    />
                  </div>
                  <select
                    value={categoryFilter}
                    onChange={(e) => setCategoryFilter(e.target.value)}
                    className="px-2.5 py-1.5 text-xs rounded-xl bg-[#090B10] border border-white/[0.08] text-zinc-300 focus:outline-none focus:border-emerald-400"
                  >
                    <option value="ALL">All Categories</option>
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value)}
                    className="px-2.5 py-1.5 text-xs rounded-xl bg-[#090B10] border border-white/[0.08] text-zinc-300 focus:outline-none focus:border-emerald-400"
                  >
                    <option value="amount-desc">Highest GH₵</option>
                    <option value="amount-asc">Lowest GH₵</option>
                    <option value="renewal-asc">Next Renewal</option>
                    <option value="name-asc">Name (A–Z)</option>
                  </select>
                </div>
              </div>

              {/* Rows */}
              {filteredSubs.length === 0 ? (
                <div className="py-12 text-center text-xs text-zinc-500">
                  No subscriptions match your current filters.
                </div>
              ) : (
                <div className="divide-y divide-white/[0.06]">
                  {filteredSubs.map((sub) => {
                    const catStyle = CATEGORY_STYLES[sub.category] || CATEGORY_STYLES.Other;
                    const isPaused = sub.status === 'paused';

                    return (
                      <div
                        key={sub.id}
                        className={`px-4 sm:px-5 py-3.5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-4 hover:bg-white/[0.025] transition-colors ${
                          isPaused ? 'opacity-55' : ''
                        }`}
                      >
                        <div className="flex items-center gap-3.5 min-w-0 flex-1">
                          <BrandLogo name={sub.name} category={sub.category} size="lg" />
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-semibold text-zinc-100 truncate">
                                {sub.name}
                              </span>
                              <span
                                className={`text-[10px] font-medium px-2 py-0.5 rounded-full border ${catStyle.bg} ${catStyle.text} ${catStyle.border}`}
                              >
                                {sub.category}
                              </span>
                              {sub.source === 'ai-ocr' && (
                                <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/12 text-emerald-300">
                                  <Sparkles className="w-2.5 h-2.5" />
                                  AI OCR
                                </span>
                              )}
                              {sub.source === 'statement-scan' && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-sky-500/12 text-sky-300">
                                  Statement
                                </span>
                              )}
                              {isPaused && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-zinc-700/60 text-zinc-300">
                                  Paused
                                </span>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 mt-1 text-xs text-zinc-400">
                              <span>{cadenceLabel(sub.cadence)}</span>
                              <span>·</span>
                              <span>Next: {formatShortDate(sub.nextBillingDate)}</span>
                              {sub.notes && (
                                <>
                                  <span className="hidden md:inline">·</span>
                                  <span className="hidden md:inline text-zinc-500 truncate max-w-xs">
                                    {sub.notes}
                                  </span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-4 shrink-0 ml-auto">
                          <div className="text-right">
                            <div className="text-sm font-semibold font-mono-num text-zinc-50">
                              {formatGHS(sub.amount)}
                            </div>
                            <div className="text-[11px] font-mono-num text-zinc-500">
                              {formatGHS(toAnnualGHS(sub.amount, sub.cadence))}/yr
                            </div>
                          </div>

                          <div className="flex items-center gap-1">
                            <button
                              onClick={() => handleToggleStatus(sub.id)}
                              title={isPaused ? 'Resume subscription' : 'Pause subscription'}
                              className="p-2 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.07] transition-colors cursor-pointer"
                            >
                              {isPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                            </button>
                            <button
                              onClick={() => {
                                setEditingSub(sub);
                                setAddEditOpen(true);
                              }}
                              title="Edit"
                              className="p-2 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.07] transition-colors cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => handleDelete(sub.id)}
                              title="Delete"
                              className="p-2 rounded-lg text-zinc-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </>
        )}
      </main>

      {/* Modals */}
      <StatementScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onImport={handleImport}
        openRouterKey={openRouterKey}
        openRouterModel={openRouterModel}
        hasServerKey={hasServerKey}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <AddEditModal
        open={addEditOpen}
        initial={editingSub}
        onClose={() => {
          setAddEditOpen(false);
          setEditingSub(null);
        }}
        onSave={handleSaveSub}
      />

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        apiKey={openRouterKey}
        model={openRouterModel}
        onSaveSettings={handleSaveSettings}
        hasServerKey={hasServerKey}
      />
    </div>
  );
}
