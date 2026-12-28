import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Sparkles,
  Plus,
  Search,
  CalendarClock,
  Pause,
  Play,
  Pencil,
  Trash2,
  UploadCloud,
  TrendingUp,
  Layers,
  CheckCircle2,
  LogOut,
  Globe,
  Download,
  Calendar,
  Settings,
  ChevronDown,
  PiggyBank,
  Check,
  AlertTriangle,
  RotateCcw,
  List,
} from 'lucide-react';
import CategoryDonut from './components/CategoryDonut.jsx';
import RenewalCalendar from './components/RenewalCalendar.jsx';
import StatementScannerModal from './components/StatementScannerModal.jsx';
import AddEditModal from './components/AddEditModal.jsx';
import AccountModal from './components/AccountModal.jsx';
import BrandLogo from './components/BrandLogo.jsx';
import AuthScreen from './components/AuthScreen.jsx';
import {
  CATEGORIES,
  CATEGORY_STYLES,
  CURRENCIES,
  DEFAULT_FX_RATES,
  cadenceLabel,
  convertAmount,
  daysUntil,
  formatCurrency,
  formatShortDate,
  getInitials,
  toAnnualAmount,
  toMonthlyAmount,
} from './lib/format.js';

export default function App() {
  const [user, setUser] = useState(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [resetToken, setResetToken] = useState(() => {
    try {
      return new URLSearchParams(window.location.search).get('resetToken') || '';
    } catch {
      return '';
    }
  });
  const [subscriptions, setSubscriptions] = useState([]);
  const [lastScanMeta, setLastScanMeta] = useState(null);
  const [scanQuota, setScanQuota] = useState(null);
  const [fxRates, setFxRates] = useState(DEFAULT_FX_RATES);

  const [billingView, setBillingView] = useState('monthly'); // monthly | annual
  const [renewalsView, setRenewalsView] = useState('timeline'); // timeline | calendar
  const [statusFilter, setStatusFilter] = useState('all'); // all | active | paused
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState('amount-desc');
  const [selectedIds, setSelectedIds] = useState(new Set());

  const [scannerOpen, setScannerOpen] = useState(false);
  const [addEditOpen, setAddEditOpen] = useState(false);
  const [editingSub, setEditingSub] = useState(null);
  const [accountOpen, setAccountOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const profileMenuRef = useRef(null);

  const [toast, setToast] = useState(null); // { message, undoAction? }
  const toastTimerRef = useRef(null);

  const currency = user?.currency || 'USD';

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
        if (data.scanQuota) setScanQuota(data.scanQuota);
      }
    } catch {}
  }

  useEffect(() => {
    Promise.all([
      fetch('/api/fx-rates').then((r) => r.json()).catch(() => null),
      fetch('/api/auth/me').then((r) => (r.ok ? r.json() : { user: null })).catch(() => ({ user: null })),
    ]).then(([fx, me]) => {
      if (fx?.rates) setFxRates(fx.rates);
      if (me?.user) setUser(me.user);
      setAuthChecked(true);
    });
  }, []);

  useEffect(() => {
    if (user) {
      loadUserData();
    } else {
      setSubscriptions([]);
      setLastScanMeta(null);
      setScanQuota(null);
      setSelectedIds(new Set());
    }
  }, [user?.id]);

  // Close profile dropdown on outside click
  useEffect(() => {
    if (!profileMenuOpen) return;
    function handleOutside(e) {
      if (profileMenuRef.current && !profileMenuRef.current.contains(e.target)) {
        setProfileMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [profileMenuOpen]);

  function showToast(message, undoAction = null) {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast({ message, undoAction });
    toastTimerRef.current = setTimeout(() => setToast(null), undoAction ? 6000 : 3500);
  }

  async function handleLogout() {
    setProfileMenuOpen(false);
    await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setUser(null);
    setSubscriptions([]);
    setLastScanMeta(null);
    setScanQuota(null);
  }

  async function handleCurrencyChange(nextCurrency) {
    setUser((prev) => (prev ? { ...prev, currency: nextCurrency } : prev));
    try {
      const res = await fetch('/api/user/currency', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currency: nextCurrency }),
      });
      if (res.ok) {
        showToast(`Display currency updated to ${nextCurrency}.`);
      }
    } catch {
      showToast('Could not save currency preference.');
    }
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
          ? `Saved ${data.addedCount} subscription${data.addedCount === 1 ? '' : 's'}.`
          : 'Updated existing subscriptions.'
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

  async function restoreDeletedSubscriptions(deletedItems) {
    setToast(null);
    if (!deletedItems.length) return;
    try {
      const res = await fetch('/api/subscriptions/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subscriptions: deletedItems }),
      });
      const data = await res.json();
      if (res.ok) {
        setSubscriptions(data.subscriptions || []);
        showToast(
          `Restored ${deletedItems.length} subscription${deletedItems.length === 1 ? '' : 's'}.`
        );
      }
    } catch {
      showToast('Could not restore subscription.');
    }
  }

  async function handleDelete(id) {
    const deleted = subscriptions.find((s) => s.id === id);
    if (!deleted) return;
    setSubscriptions((prev) => prev.filter((s) => s.id !== id));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
    await fetch(`/api/subscriptions/${id}`, { method: 'DELETE' }).catch(() => {});
    showToast(`Deleted ${deleted.name}.`, () => restoreDeletedSubscriptions([deleted]));
  }

  async function handleBulkAction(action) {
    const ids = Array.from(selectedIds);
    if (!ids.length) return;
    const deletedSnapshot =
      action === 'delete' ? subscriptions.filter((s) => selectedIds.has(s.id)) : [];

    try {
      const res = await fetch('/api/subscriptions/bulk-action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids, action }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Bulk action failed.');
        return;
      }
      setSubscriptions(data.subscriptions || []);
      setSelectedIds(new Set());
      if (action === 'delete') {
        showToast(
          `Deleted ${ids.length} subscription${ids.length === 1 ? '' : 's'}.`,
          () => restoreDeletedSubscriptions(deletedSnapshot)
        );
      } else {
        showToast(
          `${action === 'pause' ? 'Paused' : 'Resumed'} ${ids.length} subscription${ids.length === 1 ? '' : 's'}.`
        );
      }
    } catch {
      showToast('Network error during bulk action.');
    }
  }

  function toggleRowSelect(id) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  // Metrics (FX-converted into user's display currency)
  const stats = useMemo(() => {
    const active = subscriptions.filter((s) => s.status !== 'paused');
    const paused = subscriptions.filter((s) => s.status === 'paused');

    const monthlyTotal = active.reduce((sum, s) => {
      const m = toMonthlyAmount(s.amount, s.cadence);
      return sum + convertAmount(m, s.currency || currency, currency, fxRates);
    }, 0);
    const annualTotal = active.reduce((sum, s) => {
      const a = toAnnualAmount(s.amount, s.cadence);
      return sum + convertAmount(a, s.currency || currency, currency, fxRates);
    }, 0);
    const pausedAnnualSavings = paused.reduce((sum, s) => {
      const a = toAnnualAmount(s.amount, s.cadence);
      return sum + convertAmount(a, s.currency || currency, currency, fxRates);
    }, 0);

    const upcoming7 = active.filter((s) => {
      const d = daysUntil(s.nextBillingDate);
      return d !== null && d >= 0 && d <= 7;
    });
    const upcoming7Total = upcoming7.reduce(
      (sum, s) => sum + convertAmount(s.amount, s.currency || currency, currency, fxRates),
      0
    );

    const upcoming30 = active
      .map((s) => ({ ...s, days: daysUntil(s.nextBillingDate) }))
      .filter((s) => s.days !== null && s.days >= -2 && s.days <= 35)
      .sort((a, b) => a.days - b.days);

    // Detect duplicate active subscriptions by normalized name
    const countsByName = new Map();
    for (const s of active) {
      const key = s.name.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
      countsByName.set(key, (countsByName.get(key) || 0) + 1);
    }
    const duplicateNames = Array.from(countsByName.entries())
      .filter(([, count]) => count > 1)
      .map(([key]) => key);

    return {
      activeCount: active.length,
      pausedCount: paused.length,
      monthlyTotal,
      annualTotal,
      pausedAnnualSavings,
      avgMonthlyPerSub: active.length > 0 ? monthlyTotal / active.length : 0,
      upcoming7Count: upcoming7.length,
      upcoming7Total,
      upcoming30,
      duplicateKeySet: new Set(duplicateNames),
    };
  }, [subscriptions, currency, fxRates]);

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
        const aMonthly = convertAmount(
          toMonthlyAmount(a.amount, a.cadence),
          a.currency || currency,
          currency,
          fxRates
        );
        const bMonthly = convertAmount(
          toMonthlyAmount(b.amount, b.cadence),
          b.currency || currency,
          currency,
          fxRates
        );
        if (sortBy === 'amount-desc') return bMonthly - aMonthly;
        if (sortBy === 'amount-asc') return aMonthly - bMonthly;
        if (sortBy === 'renewal-asc') return (a.nextBillingDate || '').localeCompare(b.nextBillingDate || '');
        if (sortBy === 'name-asc') return a.name.localeCompare(b.name);
        return 0;
      });
  }, [subscriptions, statusFilter, categoryFilter, searchQuery, sortBy, currency, fxRates]);

  const allFilteredSelected =
    filteredSubs.length > 0 && filteredSubs.every((s) => selectedIds.has(s.id));

  function toggleSelectAllFiltered() {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const s of filteredSubs) {
        if (allFilteredSelected) next.delete(s.id);
        else next.add(s.id);
      }
      return next;
    });
  }

  if (!authChecked) {
    return (
      <div className="min-h-screen bg-[#090B10] text-zinc-400 flex items-center justify-center text-xs">
        Loading SubsPulse...
      </div>
    );
  }

  if (!user || resetToken) {
    return (
      <AuthScreen
        initialResetToken={resetToken}
        onResetComplete={() => {
          setResetToken('');
          try {
            window.history.replaceState({}, '', window.location.pathname);
          } catch {}
        }}
        onAuthenticated={(u) => setUser(u)}
      />
    );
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
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-emerald-400 to-teal-600 flex items-center justify-center text-zinc-950 shadow-lg shadow-emerald-500/20 shrink-0">
              <Activity className="w-5 h-5 stroke-[2.5]" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-base font-bold tracking-tight text-zinc-50">
                  SubsPulse
                </span>
                <span className="text-[10px] font-mono-num font-semibold px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/25">
                  {currency}
                </span>
              </div>
              <p className="text-[11px] text-zinc-400 hidden sm:block">
                Multi-Currency Subscription Tracker
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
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
              className="inline-flex items-center gap-2 px-3.5 sm:px-4 py-2 rounded-xl text-xs font-semibold bg-emerald-400 hover:bg-emerald-300 text-zinc-950 shadow-lg shadow-emerald-500/15 transition-colors cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Scan Statement</span>
            </button>

            {/* Compact Avatar Dropdown (Currency, Exports, Account, Sign Out) */}
            <div className="relative" ref={profileMenuRef}>
              <button
                type="button"
                onClick={() => setProfileMenuOpen((v) => !v)}
                aria-label="Account menu"
                className="inline-flex items-center gap-2 pl-1.5 pr-2.5 py-1.5 rounded-xl border border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.07] transition-colors cursor-pointer"
              >
                <span className="w-7 h-7 rounded-lg bg-emerald-500/20 border border-emerald-500/35 text-emerald-300 text-[11px] font-bold flex items-center justify-center">
                  {getInitials(user.name)}
                </span>
                <span className="hidden md:inline max-w-[96px] truncate text-xs font-medium text-zinc-200">
                  {user.name}
                </span>
                <ChevronDown className="w-3.5 h-3.5 text-zinc-400" />
              </button>

              {profileMenuOpen && (
                <div className="absolute right-0 mt-2 w-64 rounded-2xl border border-white/[0.1] bg-[#11151E] shadow-2xl p-2 z-50 space-y-1">
                  <div className="px-3 py-2 border-b border-white/[0.07]">
                    <div className="text-xs font-semibold text-zinc-100 truncate">{user.name}</div>
                    <div className="text-[11px] text-zinc-400 truncate">{user.email}</div>
                  </div>

                  {/* Quick Display Currency Switcher */}
                  <div className="px-3 py-2 border-b border-white/[0.07]">
                    <label className="flex items-center gap-1.5 text-[11px] text-zinc-400 mb-1.5">
                      <Globe className="w-3 h-3" />
                      Display Currency
                    </label>
                    <select
                      aria-label="Select display currency"
                      value={currency}
                      onChange={(e) => handleCurrencyChange(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs font-mono-num rounded-lg bg-[#090B10] border border-white/[0.1] text-zinc-100 focus:outline-none focus:border-emerald-400"
                    >
                      {CURRENCIES.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.code} ({c.symbol}) — {c.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  {subscriptions.length > 0 && (
                    <div className="py-1 border-b border-white/[0.07] space-y-0.5">
                      <a
                        href="/api/subscriptions/export.csv"
                        download="subspulse-subscriptions.csv"
                        onClick={() => setProfileMenuOpen(false)}
                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs text-zinc-300 hover:text-zinc-100 hover:bg-white/[0.06] transition-colors"
                      >
                        <Download className="w-3.5 h-3.5 text-zinc-400" />
                        Export Subscriptions (CSV)
                      </a>
                      <a
                        href="/api/subscriptions/calendar.ics"
                        download="subspulse-renewals.ics"
                        onClick={() => setProfileMenuOpen(false)}
                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs text-zinc-300 hover:text-zinc-100 hover:bg-white/[0.06] transition-colors"
                      >
                        <Calendar className="w-3.5 h-3.5 text-zinc-400" />
                        Export Renewal Reminders (.ics)
                      </a>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      setAccountOpen(true);
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs text-zinc-300 hover:text-zinc-100 hover:bg-white/[0.06] transition-colors cursor-pointer"
                  >
                    <Settings className="w-3.5 h-3.5 text-zinc-400" />
                    Account Settings
                  </button>

                  <button
                    type="button"
                    onClick={handleLogout}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs text-rose-300 hover:text-rose-200 hover:bg-rose-500/10 transition-colors cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Sign Out
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="relative max-w-6xl mx-auto px-4 sm:px-6 py-7 space-y-6">
        {/* Toast with optional Undo */}
        {toast && (
          <div className="fixed bottom-5 right-5 z-50 flex items-center gap-3 px-4 py-3 rounded-xl bg-[#151B28] border border-emerald-500/35 text-xs font-medium text-zinc-100 shadow-2xl">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{toast.message}</span>
            {toast.undoAction && (
              <button
                type="button"
                onClick={toast.undoAction}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-zinc-950 font-semibold transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                Undo
              </button>
            )}
          </div>
        )}

        {subscriptions.length === 0 ? (
          /* Empty / Onboarding Hero */
          <section className="rounded-3xl border border-white/[0.08] bg-gradient-to-b from-[#121722] to-[#0D1018] p-8 sm:p-12 text-center space-y-6">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 text-xs font-medium">
              <Sparkles className="w-3.5 h-3.5" />
              Statement Scanner · Multi-Currency ({currency})
            </div>

            <div className="max-w-xl mx-auto space-y-2.5">
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-zinc-50">
                Find every running subscription hiding in your bank statement.
              </h1>
              <p className="text-sm text-zinc-400 leading-relaxed">
                Upload any bank or card statement (PDF, passworded PDF, Excel, or CSV). SubsPulse scans the debits inside, surfaces likely and possible subscriptions, and lets you pick exactly which ones to track.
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
                  desc: 'PDF (including passworded bank PDFs), CSV, or Excel from any bank or card provider — up to 1 scan per day.',
                },
                {
                  icon: Sparkles,
                  title: '2. Automatic Detection',
                  desc: 'SubsPulse extracts debits from your statement and surfaces likely recurring subscriptions automatically.',
                },
                {
                  icon: CalendarClock,
                  title: '3. Track in Your Currency',
                  desc: 'Mix subscriptions in any currency with live FX conversion, calendar reminders, and renewal tracking.',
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
            {/* Duplicate Active Subscriptions Alert */}
            {stats.duplicateKeySet.size > 0 && (
              <div className="flex items-center gap-3 px-4 py-3 rounded-2xl bg-amber-500/10 border border-amber-500/25 text-amber-200 text-xs">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                <span>
                  Potential duplicate active subscriptions detected ({stats.duplicateKeySet.size}{' '}
                  service{stats.duplicateKeySet.size === 1 ? '' : 's'} listed more than once). Review the flagged rows below.
                </span>
              </div>
            )}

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
                    {formatCurrency(
                      billingView === 'monthly' ? stats.monthlyTotal : stats.annualTotal,
                      currency
                    )}
                  </div>
                  <div className="text-[11px] text-zinc-400 mt-1 font-mono-num">
                    {billingView === 'monthly'
                      ? `${formatCurrency(stats.annualTotal, currency)} / year`
                      : `${formatCurrency(stats.monthlyTotal, currency)} / month`}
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
                    {formatCurrency(stats.upcoming7Total, currency)}
                  </div>
                  <div className="text-[11px] text-zinc-400 mt-1">
                    {stats.upcoming7Count} renewal{stats.upcoming7Count === 1 ? '' : 's'} coming up
                  </div>
                </div>
              </div>

              {/* Actionable 4th KPI: Yearly Savings (Paused) or Avg Cost / Sub */}
              <div className="rounded-2xl border border-white/[0.08] bg-[#11151E] p-5 flex flex-col justify-between">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-zinc-400">
                    {stats.pausedCount > 0 ? 'Yearly Savings (Paused)' : 'Avg. Monthly / Sub'}
                  </span>
                  <PiggyBank className="w-4 h-4 text-emerald-400" />
                </div>
                <div className="mt-3">
                  <div className="text-2xl font-bold font-mono-num text-zinc-50">
                    {formatCurrency(
                      stats.pausedCount > 0 ? stats.pausedAnnualSavings : stats.avgMonthlyPerSub,
                      currency
                    )}
                  </div>
                  <div className="text-[11px] text-zinc-400 mt-1">
                    {stats.pausedCount > 0
                      ? `From ${stats.pausedCount} paused plan${stats.pausedCount === 1 ? '' : 's'}`
                      : `Across ${stats.activeCount} active plan${stats.activeCount === 1 ? '' : 's'}`}
                  </div>
                </div>
              </div>
            </section>

            {/* Analytics Row */}
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-6">
                <CategoryDonut
                  subscriptions={subscriptions}
                  currency={currency}
                  fxRates={fxRates}
                  selectedCategory={categoryFilter}
                  onSelectCategory={setCategoryFilter}
                />
              </div>

              {/* Upcoming Renewals (Timeline / Calendar Toggle + .ics export) */}
              <div className="lg:col-span-6 rounded-2xl border border-white/[0.08] bg-[#11151E] p-5 flex flex-col">
                <div className="flex items-center justify-between gap-2 mb-4">
                  <div>
                    <h2 className="text-sm font-semibold text-zinc-100">Upcoming Renewals</h2>
                    <p className="text-xs text-zinc-400 mt-0.5">
                      {renewalsView === 'timeline'
                        ? 'Next 30 days in chronological order'
                        : 'Monthly renewal calendar'}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <a
                      href="/api/subscriptions/calendar.ics"
                      download="subspulse-renewals.ics"
                      title="Export renewal reminders (.ics)"
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-zinc-300 transition-colors"
                    >
                      <Download className="w-3 h-3" />
                      .ics
                    </a>
                    <div className="inline-flex rounded-lg bg-[#090B10] p-0.5 border border-white/[0.08]">
                      <button
                        type="button"
                        onClick={() => setRenewalsView('timeline')}
                        title="Timeline view"
                        className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                          renewalsView === 'timeline'
                            ? 'bg-white/[0.1] text-zinc-100'
                            : 'text-zinc-500 hover:text-zinc-300'
                        }`}
                      >
                        <List className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setRenewalsView('calendar')}
                        title="Calendar view"
                        className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                          renewalsView === 'calendar'
                            ? 'bg-white/[0.1] text-zinc-100'
                            : 'text-zinc-500 hover:text-zinc-300'
                        }`}
                      >
                        <Calendar className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>

                {renewalsView === 'calendar' ? (
                  <RenewalCalendar
                    subscriptions={subscriptions}
                    currency={currency}
                    fxRates={fxRates}
                  />
                ) : stats.upcoming30.length === 0 ? (
                  <div className="flex-1 flex items-center justify-center py-10 text-xs text-zinc-500">
                    No renewals scheduled in the next 30 days.
                  </div>
                ) : (
                  <div className="space-y-2 overflow-y-auto max-h-56 pr-1">
                    {stats.upcoming30.slice(0, 6).map((sub) => {
                      const badgeText =
                        sub.days < 0
                          ? 'Due'
                          : sub.days === 0
                          ? 'Today'
                          : sub.days === 1
                          ? 'Tomorrow'
                          : `In ${sub.days}d`;
                      const urgent = sub.days <= 3;
                      const displayAmt = convertAmount(
                        sub.amount,
                        sub.currency || currency,
                        currency,
                        fxRates
                      );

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
                              {formatCurrency(displayAmt, currency)}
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
              {/* Bulk Action Bar when rows are selected */}
              {selectedIds.size > 0 && (
                <div className="px-4 sm:px-5 py-2.5 bg-emerald-500/10 border-b border-emerald-500/25 flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs font-semibold text-emerald-200">
                    {selectedIds.size} subscription{selectedIds.size === 1 ? '' : 's'} selected
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleBulkAction('pause')}
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-medium bg-white/[0.08] hover:bg-white/[0.14] text-zinc-100 cursor-pointer"
                    >
                      <Pause className="w-3 h-3" />
                      Pause
                    </button>
                    <button
                      type="button"
                      onClick={() => handleBulkAction('resume')}
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-medium bg-white/[0.08] hover:bg-white/[0.14] text-zinc-100 cursor-pointer"
                    >
                      <Play className="w-3 h-3" />
                      Resume
                    </button>
                    <button
                      type="button"
                      onClick={() => handleBulkAction('delete')}
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-medium bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                      Delete
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedIds(new Set())}
                      className="text-xs text-zinc-400 hover:text-zinc-200 px-2 py-1 cursor-pointer"
                    >
                      Clear
                    </button>
                  </div>
                </div>
              )}

              {/* Toolbar */}
              <div className="p-4 sm:p-5 border-b border-white/[0.07] flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={toggleSelectAllFiltered}
                    title="Select all visible"
                    className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                      allFilteredSelected
                        ? 'bg-emerald-500 text-zinc-950'
                        : 'border border-zinc-600 bg-transparent hover:border-zinc-400'
                    }`}
                  >
                    {allFilteredSelected && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                  </button>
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
                    <option value="amount-desc">Highest Spend</option>
                    <option value="amount-asc">Lowest Spend</option>
                    <option value="renewal-asc">Next Renewal</option>
                    <option value="name-asc">Name (A–Z)</option>
                  </select>
                  <a
                    href="/api/subscriptions/export.csv"
                    download="subspulse-subscriptions.csv"
                    title="Export CSV"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded-xl bg-[#090B10] border border-white/[0.08] text-zinc-300 hover:text-zinc-100 hover:border-white/[0.15] transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">CSV</span>
                  </a>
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
                    const isSelected = selectedIds.has(sub.id);
                    const subCurr = sub.currency || currency;
                    const isMixedCurrency = subCurr !== currency;
                    const convertedAmount = convertAmount(sub.amount, subCurr, currency, fxRates);
                    const convertedAnnual = convertAmount(
                      toAnnualAmount(sub.amount, sub.cadence),
                      subCurr,
                      currency,
                      fxRates
                    );
                    const nameKey = sub.name.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
                    const isDuplicateActive = !isPaused && stats.duplicateKeySet.has(nameKey);

                    return (
                      <div
                        key={sub.id}
                        className={`px-4 sm:px-5 py-3.5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-4 hover:bg-white/[0.025] transition-colors ${
                          isPaused ? 'opacity-55' : ''
                        } ${isSelected ? 'bg-emerald-500/[0.04]' : ''}`}
                      >
                        <div className="flex items-center gap-3.5 min-w-0 flex-1">
                          <button
                            type="button"
                            onClick={() => toggleRowSelect(sub.id)}
                            aria-label={`Select ${sub.name}`}
                            className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                              isSelected
                                ? 'bg-emerald-500 text-zinc-950'
                                : 'border border-zinc-700 bg-transparent hover:border-zinc-500'
                            }`}
                          >
                            {isSelected && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                          </button>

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
                              {isDuplicateActive && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                                  Duplicate
                                </span>
                              )}
                              {(sub.source === 'ai-ocr' || sub.source === 'statement-scan') && (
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
                              {formatCurrency(sub.amount, subCurr)}
                            </div>
                            <div className="text-[11px] font-mono-num text-zinc-500">
                              {isMixedCurrency
                                ? `≈ ${formatCurrency(convertedAmount, currency)}`
                                : `${formatCurrency(convertedAnnual, currency)}/yr`}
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
        currency={currency}
        fxRates={fxRates}
        scanQuota={scanQuota}
        lastScanMeta={lastScanMeta}
        onQuotaUpdate={setScanQuota}
      />

      <AddEditModal
        open={addEditOpen}
        initial={editingSub}
        currency={currency}
        onClose={() => {
          setAddEditOpen(false);
          setEditingSub(null);
        }}
        onSave={handleSaveSub}
      />

      <AccountModal
        open={accountOpen}
        user={user}
        onClose={() => setAccountOpen(false)}
        onUserUpdated={(updated) => {
          setUser(updated);
          showToast('Account updated.');
        }}
        onAccountDeleted={() => {
          setAccountOpen(false);
          setUser(null);
          setSubscriptions([]);
          setLastScanMeta(null);
          setScanQuota(null);
        }}
      />
    </div>
  );
}
