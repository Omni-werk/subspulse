import React, { useEffect, useState } from 'react';
import { X, User, Lock, Trash2, AlertCircle, CheckCircle2 } from 'lucide-react';
import { CURRENCIES } from '../lib/format.js';

export default function AccountModal({ open, user, onClose, onUserUpdated, onAccountDeleted }) {
  const [tab, setTab] = useState('profile'); // profile | password | danger
  const [name, setName] = useState(user?.name || '');
  const [currency, setCurrency] = useState(user?.currency || 'USD');

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [deletePassword, setDeletePassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);

  useEffect(() => {
    if (!open) return;
    setName(user?.name || '');
    setCurrency(user?.currency || 'USD');
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setDeletePassword('');
    setError(null);
    setSuccess(null);
  }, [open, user]);

  if (!open) return null;

  async function handleProfileSave(e) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setLoading(true);
    try {
      const res = await fetch('/api/user/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim(), currency }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not update profile.');
        return;
      }
      onUserUpdated(data.user);
      setSuccess('Profile updated.');
    } catch {
      setError('Network error while updating profile.');
    } finally {
      setLoading(false);
    }
  }

  async function handlePasswordSave(e) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    if (newPassword !== confirmPassword) {
      setError('New passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      const res = await fetch('/api/user/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not change password.');
        return;
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setSuccess('Password updated. Other sessions were signed out.');
    } catch {
      setError('Network error while changing password.');
    } finally {
      setLoading(false);
    }
  }

  async function handleDeleteAccount(e) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/user/account', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: deletePassword }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not delete account.');
        return;
      }
      onAccountDeleted();
    } catch {
      setError('Network error while deleting account.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl border border-white/[0.1] bg-[#0F131C] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/[0.08]">
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">Account Settings</h2>
            <p className="text-[11px] text-zinc-400">{user?.email}</p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-5 pt-4">
          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#090B10] border border-white/[0.07]">
            {[
              { id: 'profile', label: 'Profile', icon: User },
              { id: 'password', label: 'Password', icon: Lock },
              { id: 'danger', label: 'Delete', icon: Trash2 },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setTab(t.id);
                  setError(null);
                  setSuccess(null);
                }}
                className={`inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  tab === t.id
                    ? t.id === 'danger'
                      ? 'bg-rose-500/20 text-rose-300'
                      : 'bg-white/[0.1] text-zinc-50'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <t.icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="p-5 space-y-4">
          {error && (
            <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-200 text-xs">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
              <span>{error}</span>
            </div>
          )}
          {success && (
            <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-200 text-xs">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
              <span>{success}</span>
            </div>
          )}

          {tab === 'profile' && (
            <form onSubmit={handleProfileSave} className="space-y-4">
              <div>
                <label className="block text-xs text-zinc-400 mb-1.5">Display Name</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl bg-[#090B10] border border-white/[0.1] text-zinc-100 focus:outline-none focus:border-emerald-400"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1.5">Display Currency</label>
                <select
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl bg-[#090B10] border border-white/[0.1] text-zinc-100 focus:outline-none focus:border-emerald-400"
                >
                  {CURRENCIES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.code} ({c.symbol}) — {c.name}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-zinc-500 mt-1.5">
                  Mixed-currency subscriptions are automatically converted to this currency in totals.
                </p>
              </div>
              <div className="flex justify-end pt-1">
                <button
                  type="submit"
                  disabled={loading}
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-emerald-400 hover:bg-emerald-300 disabled:opacity-50 text-zinc-950 cursor-pointer"
                >
                  {loading ? 'Saving...' : 'Save Profile'}
                </button>
              </div>
            </form>
          )}

          {tab === 'password' && (
            <form onSubmit={handlePasswordSave} className="space-y-3.5">
              <div>
                <label className="block text-xs text-zinc-400 mb-1.5">Current Password</label>
                <input
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl bg-[#090B10] border border-white/[0.1] text-zinc-100 focus:outline-none focus:border-emerald-400"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1.5">New Password</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="At least 6 characters"
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl bg-[#090B10] border border-white/[0.1] text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-emerald-400"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1.5">Confirm New Password</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl bg-[#090B10] border border-white/[0.1] text-zinc-100 focus:outline-none focus:border-emerald-400"
                />
              </div>
              <div className="flex justify-end pt-1">
                <button
                  type="submit"
                  disabled={loading}
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-emerald-400 hover:bg-emerald-300 disabled:opacity-50 text-zinc-950 cursor-pointer"
                >
                  {loading ? 'Updating...' : 'Update Password'}
                </button>
              </div>
            </form>
          )}

          {tab === 'danger' && (
            <form onSubmit={handleDeleteAccount} className="space-y-4">
              <div className="rounded-xl bg-rose-500/10 border border-rose-500/25 p-3.5 text-xs text-rose-200 leading-relaxed">
                Deleting your account permanently removes your profile, sessions, scan history, and all tracked subscriptions. This cannot be undone.
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1.5">
                  Confirm Password to Delete Account
                </label>
                <input
                  type="password"
                  required
                  value={deletePassword}
                  onChange={(e) => setDeletePassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl bg-[#090B10] border border-white/[0.1] text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-rose-400"
                />
              </div>
              <div className="flex justify-end pt-1">
                <button
                  type="submit"
                  disabled={loading}
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-rose-500 hover:bg-rose-400 disabled:opacity-50 text-white cursor-pointer"
                >
                  {loading ? 'Deleting...' : 'Delete Account Forever'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
