import React, { useState } from 'react';
import {
  Activity,
  Lock,
  Mail,
  User,
  ArrowRight,
  ArrowLeft,
  AlertCircle,
  CheckCircle2,
  Globe,
  ShieldCheck,
} from 'lucide-react';
import { CURRENCIES } from '../lib/format.js';

export default function AuthScreen({ onAuthenticated, initialResetToken = '', onResetComplete }) {
  const [mode, setMode] = useState(initialResetToken ? 'reset' : 'login'); // login | register | forgot | reset
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [currency, setCurrency] = useState('USD');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);

  async function handleSubmit(e) {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (mode === 'forgot') {
      setLoading(true);
      try {
        const res = await fetch('/api/auth/forgot-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email }),
        });
        const data = await res.json();
        if (!res.ok) {
          setError(data.error || 'Could not send reset email.');
          return;
        }
        setNotice(data.message || 'Check your email for a password reset link.');
      } catch {
        setError('Could not reach the server. Please try again.');
      } finally {
        setLoading(false);
      }
      return;
    }

    if (mode === 'reset') {
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
      setLoading(true);
      try {
        const res = await fetch('/api/auth/reset-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: initialResetToken, password }),
        });
        const data = await res.json();
        if (!res.ok) {
          setError(data.error || 'Could not reset password.');
          return;
        }
        if (onResetComplete) onResetComplete();
        if (data.user) {
          onAuthenticated(data.user);
        } else {
          setMode('login');
          setPassword('');
          setConfirmPassword('');
          setNotice('Password updated. You can now sign in.');
        }
      } catch {
        setError('Could not reach the server. Please try again.');
      } finally {
        setLoading(false);
      }
      return;
    }

    setLoading(true);
    try {
      const endpoint = mode === 'register' ? '/api/auth/register' : '/api/auth/login';
      const payload =
        mode === 'register' ? { name, email, password, currency } : { email, password };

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
            </div>
            <p className="text-xs text-zinc-400 mt-1">
              Track and manage your recurring subscriptions
            </p>
          </div>
        </div>

        {/* Card */}
        <div className="rounded-2xl border border-white/[0.09] bg-[#11151E] p-6 shadow-2xl space-y-5">
          {/* Mode Tabs (Sign In / Create Account) */}
          {(mode === 'login' || mode === 'register') && (
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#090B10] border border-white/[0.07]">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                  setNotice(null);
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
                  setNotice(null);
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
          )}

          {mode === 'forgot' && (
            <div className="space-y-1">
              <h2 className="text-sm font-semibold text-zinc-100">Reset your password</h2>
              <p className="text-xs text-zinc-400">
                Enter your email address and we&apos;ll send you a link to choose a new password.
              </p>
            </div>
          )}

          {mode === 'reset' && (
            <div className="space-y-1">
              <h2 className="text-sm font-semibold text-zinc-100">Choose a new password</h2>
              <p className="text-xs text-zinc-400">
                Enter a new password for your SubsPulse account.
              </p>
            </div>
          )}

          {error && (
            <div className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-200 text-xs">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
              <span>{error}</span>
            </div>
          )}

          {notice && (
            <div className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-200 text-xs">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
              <span>{notice}</span>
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

            {mode !== 'reset' && (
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
            )}

            {mode !== 'forgot' && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs text-zinc-400">
                    {mode === 'reset' ? 'New Password' : 'Password'}
                  </label>
                  {mode === 'login' && (
                    <button
                      type="button"
                      onClick={() => {
                        setMode('forgot');
                        setError(null);
                        setNotice(null);
                      }}
                      className="text-[11px] text-emerald-400 hover:text-emerald-300 cursor-pointer"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    required
                    minLength={mode === 'register' || mode === 'reset' ? 6 : undefined}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={
                      mode === 'register' || mode === 'reset'
                        ? 'At least 6 characters'
                        : 'Enter your password'
                    }
                    className="w-full pl-10 pr-3.5 py-2.5 text-sm rounded-xl bg-[#090B10] border border-white/[0.1] text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-emerald-400"
                  />
                </div>
              </div>
            )}

            {mode === 'reset' && (
              <div>
                <label className="block text-xs text-zinc-400 mb-1.5">Confirm New Password</label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Repeat new password"
                    className="w-full pl-10 pr-3.5 py-2.5 text-sm rounded-xl bg-[#090B10] border border-white/[0.1] text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-emerald-400"
                  />
                </div>
              </div>
            )}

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
                  : mode === 'forgot'
                  ? 'Sending link...'
                  : mode === 'reset'
                  ? 'Updating password...'
                  : 'Signing in...'
                : mode === 'register'
                ? 'Create Account'
                : mode === 'forgot'
                ? 'Send Reset Link'
                : mode === 'reset'
                ? 'Set New Password'
                : 'Sign In'}
              <ArrowRight className="w-4 h-4" />
            </button>

            {(mode === 'forgot' || mode === 'reset') && (
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                  setNotice(null);
                  if (onResetComplete) onResetComplete();
                }}
                className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 text-xs text-zinc-400 hover:text-zinc-200 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back to Sign In
              </button>
            )}
          </form>
        </div>

        {/* Privacy Note */}
        <div className="flex items-start justify-center gap-2 text-[11px] text-zinc-500 px-3 text-center leading-relaxed">
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-500/75 shrink-0 mt-0.5" />
          <span>
            Bank statements are processed in memory and never stored. Only the subscriptions you confirm are saved.
          </span>
        </div>
      </div>
    </div>
  );
}
