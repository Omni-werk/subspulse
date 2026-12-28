import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { CATEGORIES, CURRENCIES } from '../lib/format.js';

function defaultNextMonthISO() {
  const d = new Date();
  d.setMonth(d.getMonth() + 1);
  return d.toISOString().slice(0, 10);
}

export default function AddEditModal({ open, initial, currency = 'USD', onClose, onSave }) {
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [subCurrency, setSubCurrency] = useState(currency);
  const [cadence, setCadence] = useState('monthly');
  const [category, setCategory] = useState('Streaming');
  const [nextBillingDate, setNextBillingDate] = useState(defaultNextMonthISO());
  const [status, setStatus] = useState('active');
  const [notes, setNotes] = useState('');

  useEffect(() => {
    if (!open) return;
    if (initial) {
      setName(initial.name || '');
      setAmount(String(initial.amount ?? ''));
      setSubCurrency(initial.currency || currency);
      setCadence(initial.cadence || 'monthly');
      setCategory(initial.category || 'Other');
      setNextBillingDate(initial.nextBillingDate || defaultNextMonthISO());
      setStatus(initial.status || 'active');
      setNotes(initial.notes || '');
    } else {
      setName('');
      setAmount('');
      setSubCurrency(currency);
      setCadence('monthly');
      setCategory('Streaming');
      setNextBillingDate(defaultNextMonthISO());
      setStatus('active');
      setNotes('');
    }
  }, [open, initial, currency]);

  if (!open) return null;

  function handleSubmit(e) {
    e.preventDefault();
    const parsed = parseFloat(amount);
    if (!name.trim() || isNaN(parsed) || parsed <= 0) return;

    onSave({
      ...(initial || {}),
      id: initial?.id || `sub-${Date.now()}`,
      name: name.trim(),
      amount: Math.round(parsed * 100) / 100,
      currency: subCurrency,
      cadence,
      category,
      nextBillingDate,
      status,
      notes: notes.trim(),
      source: initial?.source || 'manual',
    });
    onClose();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl border border-white/[0.1] bg-[#0F131C] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/[0.08]">
          <h2 className="text-sm font-semibold text-zinc-100">
            {initial ? 'Edit Subscription' : 'Add Subscription'}
          </h2>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div>
            <label className="block text-xs text-zinc-400 mb-1.5">Service Name</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Netflix, Spotify, ChatGPT Plus"
              className="w-full px-3.5 py-2.5 text-sm rounded-xl bg-[#090B10] border border-white/[0.1] text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-emerald-400"
            />
          </div>

          <div className="grid grid-cols-12 gap-3">
            <div className="col-span-5">
              <label className="block text-xs text-zinc-400 mb-1.5">Amount</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="15.99"
                className="w-full px-3 py-2.5 text-sm font-mono-num rounded-xl bg-[#090B10] border border-white/[0.1] text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-emerald-400"
              />
            </div>
            <div className="col-span-3">
              <label className="block text-xs text-zinc-400 mb-1.5">Currency</label>
              <select
                value={subCurrency}
                onChange={(e) => setSubCurrency(e.target.value)}
                className="w-full px-2 py-2.5 text-sm font-mono-num rounded-xl bg-[#090B10] border border-white/[0.1] text-zinc-100 focus:outline-none focus:border-emerald-400"
              >
                {CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code}
                  </option>
                ))}
              </select>
            </div>
            <div className="col-span-4">
              <label className="block text-xs text-zinc-400 mb-1.5">Cycle</label>
              <select
                value={cadence}
                onChange={(e) => setCadence(e.target.value)}
                className="w-full px-2.5 py-2.5 text-sm rounded-xl bg-[#090B10] border border-white/[0.1] text-zinc-100 focus:outline-none focus:border-emerald-400"
              >
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
                <option value="quarterly">Quarterly</option>
                <option value="annual">Annual</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-zinc-400 mb-1.5">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-3 py-2.5 text-sm rounded-xl bg-[#090B10] border border-white/[0.1] text-zinc-100 focus:outline-none focus:border-emerald-400"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-zinc-400 mb-1.5">Next Renewal</label>
              <input
                type="date"
                required
                value={nextBillingDate}
                onChange={(e) => setNextBillingDate(e.target.value)}
                className="w-full px-3 py-2.5 text-sm rounded-xl bg-[#090B10] border border-white/[0.1] text-zinc-100 focus:outline-none focus:border-emerald-400"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs text-zinc-400 mb-1.5">Notes (optional)</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Card ending 4242, shared plan..."
              className="w-full px-3.5 py-2.5 text-sm rounded-xl bg-[#090B10] border border-white/[0.1] text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-emerald-400"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-medium text-zinc-300 hover:bg-white/[0.06] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-xl text-xs font-semibold bg-emerald-400 hover:bg-emerald-300 text-zinc-950 transition-colors cursor-pointer"
            >
              {initial ? 'Save Changes' : 'Add Subscription'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
