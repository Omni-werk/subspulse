import React, { useState } from 'react';
import {
  Activity,
  Lock,
  Mail,
  User,
  ArrowRight,
  AlertCircle,
  Database,
  Globe,
  Sparkles,
} from 'lucide-react';
import { CURRENCIES } from '../lib/format.js';

export default function AuthScreen({ onAuthenticated }) {
  const [mode, setMode] = useState('login'); // login | register
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [currency, setCurrency] = useState('USD');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  async function submitAuth({ authMode, payload }) {
    setError(null);
    setLoading(true);
    try {
      const endpoint = authMode === 'register' ? '/api/auth/register' : '/api/auth/login';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Authentication failed.');
        return;
      }
      onAuthenticated(data.user);
    } catch {
      setError('Could not reach the server. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(e) {
    e.preventDefault();
    const payload =
      mode === 'register'
        ? { name, email, password, currency }
        : { email, password };
    submitAuth({ authMode: mode, payload });
  }

  function handleDemoLogin() {
    submitAuth({
      authMode: 'login',
      payload: { email: 'demo@subspulse.app', password: 'demo1234' },
    });
  }

  return (
    <div className="min-h-screen bg-[#090B10] text-zinc-100 flex items-center justify-center p-4">
      <div
        className="pointer-events-none fixed inset-x-0 top-0 h-96 opacity-40"
        style={{
          background:
            'radial-gradient(50% 100% at 50% 0%, rgba(16, 185, 129, 0.2) 0%, rgba(9, 11, 16, 0) 100%)',
        }}
      />

      <div className="relative w-full max-w-md space-y-6">
        {/* Brand */}
        <div className="text-center space-y-3">
          <div className="mx-auto w-12 h-12 rounded-2xl bg-gradient-to-br from-emerald-400 to-teal-600 flex items-center justify-center text-zinc-950 shadow-xl shadow-emerald-500/20">
            <Activity className="w-6 h-6 stroke-[2.5]" />
          </div>
          <div>
            <div className="inline-flex items-center gap-2">
              <h1 className="text-2xl font-bold tracking-tight text-zinc-50">SubsPulse</h1>
              <span className="text-[10px] font-mono-num font-semibold px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/25">
                AI
              </span>
            </div>
            <p className="text-xs text-zinc-400 mt-1">
              Smart multi-currency subscription tracker · PostgreSQL backed
            </p>
          </div>
        </div>

        {/* Card */}
        <div className="rounded-2xl border border-white/[0.09] bg-[#11151E] p-6 shadow-2xl space-y-5">
          {/* Mode Tabs */}
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#090B10] border border-white/[0.07]">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                mode === 'login'
                  ? 'bg-white/[0.1] text-zinc-50'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError(null);
              }}
              className={`py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                mode === 'register'
                  ? 'bg-white/[0.1] text-zinc-50'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Create Account
            </button>
          </div>

          {error && (
            <div className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-200 text-xs">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <div>
                <label className="block text-xs text-zinc-400 mb-1.5">Full Name</label>
                <div className="relative">
                  <User className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Alex Morgan"
                    className="w-full pl-10 pr-3.5 py-2.5 text-sm rounded-xl bg-[#090B10] border border-white/[0.1] text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-emerald-400"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs text-zinc-400 mb-1.5">Email Address</label>
              <div className="relative">
                <Mail className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full pl-10 pr-3.5 py-2.5 text-sm rounded-xl bg-[#090B10] border border-white/[0.1] text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-emerald-400"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs text-zinc-400 mb-1.5">Password</label>
              <div className="relative">
                <Lock className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 6 characters"
                  className="w-full pl-10 pr-3.5 py-2.5 text-sm rounded-xl bg-[#090B10] border border-white/[0.1] text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-emerald-400"
                />
              </div>
            </div>

            {mode === 'register' && (
              <div>
                <label className="block text-xs text-zinc-400 mb-1.5">Preferred Currency</label>
                <div className="relative">
                  <Globe className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <select
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value)}
                    className="w-full pl-10 pr-3.5 py-2.5 text-sm rounded-xl bg-[#090B10] border border-white/[0.1] text-zinc-100 focus:outline-none focus:border-emerald-400"
                  >
                    {CURRENCIES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.code} ({c.symbol}) — {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-semibold bg-emerald-400 hover:bg-emerald-300 disabled:opacity-50 text-zinc-950 shadow-lg shadow-emerald-500/15 transition-colors cursor-pointer"
            >
              {loading
                ? mode === 'register'
                  ? 'Creating account...'
                  : 'Signing in...'
                : mode === 'register'
                ? 'Create Account'
                : 'Sign In'}
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          {mode === 'login' && (
            <div className="pt-3 border-t border-white/[0.07] space-y-2.5">
              <button
                type="button"
                disabled={loading}
                onClick={handleDemoLogin}
                className="w-full inline-flex items-center justify-center gap-2 py-2 rounded-xl text-xs font-medium bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-zinc-200 transition-colors cursor-pointer disabled:opacity-50"
              >
                <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
                Try Demo Account (demo@subspulse.app)
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center justify-center gap-2 text-[11px] text-zinc-500">
          <Database className="w-3.5 h-3.5 text-emerald-500/70" />
          <span>Your subscriptions are securely synced to PostgreSQL</span>
        </div>
      </div>
    </div>
  );
}
