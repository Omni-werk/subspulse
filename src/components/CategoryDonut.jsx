import React, { useState } from 'react';
import { X } from 'lucide-react';
import {
  CATEGORY_STYLES,
  convertAmount,
  formatCurrency,
  toMonthlyAmount,
} from '../lib/format.js';

export default function CategoryDonut({
  subscriptions,
  currency = 'USD',
  fxRates,
  selectedCategory = 'ALL',
  onSelectCategory,
}) {
  const [hovered, setHovered] = useState(null);

  const active = subscriptions.filter((s) => s.status !== 'paused');
  const totalsByCat = {};
  let grandTotal = 0;

  for (const sub of active) {
    const monthlyNative = toMonthlyAmount(sub.amount, sub.cadence);
    const monthly = convertAmount(monthlyNative, sub.currency || currency, currency, fxRates);
    totalsByCat[sub.category] = (totalsByCat[sub.category] || 0) + monthly;
    grandTotal += monthly;
  }

  const slices = Object.entries(totalsByCat)
    .sort((a, b) => b[1] - a[1])
    .map(([category, value]) => ({
      category,
      value,
      pct: grandTotal > 0 ? (value / grandTotal) * 100 : 0,
      color: (CATEGORY_STYLES[category] || CATEGORY_STYLES.Other).color,
    }));

  const radius = 70;
  const strokeWidth = 14;
  const circumference = 2 * Math.PI * radius;
  let cumulative = 0;

  const focusedCat = hovered || (selectedCategory !== 'ALL' ? selectedCategory : null);
  const activeSlice = focusedCat ? slices.find((s) => s.category === focusedCat) : null;

  function handleCategoryClick(cat) {
    if (!onSelectCategory) return;
    onSelectCategory(selectedCategory === cat ? 'ALL' : cat);
  }

  return (
    <div className="rounded-2xl border border-white/[0.08] bg-[#11151E] p-5 flex flex-col justify-between h-full">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h2 className="text-sm font-semibold text-zinc-100">Spend by Category</h2>
          <p className="text-xs text-zinc-400 mt-0.5">
            Click a category to filter the ledger
          </p>
        </div>
        <div className="flex items-center gap-2">
          {selectedCategory !== 'ALL' && onSelectCategory && (
            <button
              type="button"
              onClick={() => onSelectCategory('ALL')}
              className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/25 cursor-pointer"
            >
              {selectedCategory}
              <X className="w-3 h-3" />
            </button>
          )}
          <span className="text-[11px] font-mono-num px-2 py-0.5 rounded-full bg-white/[0.05] text-zinc-400 border border-white/[0.06]">
            {currency} / mo
          </span>
        </div>
      </div>

      {slices.length === 0 ? (
        <div className="flex-1 flex items-center justify-center py-10 text-xs text-zinc-500">
          No active subscriptions yet.
        </div>
      ) : (
        <div className="flex flex-col sm:flex-row items-center gap-6">
          <div className="relative w-44 h-44 shrink-0 flex items-center justify-center">
            <svg viewBox="0 0 180 180" className="w-full h-full -rotate-90">
              <circle
                cx="90"
                cy="90"
                r={radius}
                fill="none"
                stroke="rgba(255,255,255,0.06)"
                strokeWidth={strokeWidth}
              />
              {slices.map((slice) => {
                const dash = (slice.pct / 100) * circumference;
                const gap = Math.max(0, circumference - dash);
                const offset = -cumulative;
                cumulative += dash;
                const isSelected = selectedCategory === slice.category;
                const isHighlighted = hovered === slice.category || isSelected;
                const isDimmed = Boolean(focusedCat) && !isHighlighted;

                return (
                  <circle
                    key={slice.category}
                    cx="90"
                    cy="90"
                    r={radius}
                    fill="none"
                    stroke={slice.color}
                    strokeWidth={isHighlighted ? strokeWidth + 3 : strokeWidth}
                    strokeDasharray={`${Math.max(0, dash - 2)} ${gap + 2}`}
                    strokeDashoffset={offset}
                    strokeLinecap="butt"
                    className="transition-all duration-200 cursor-pointer"
                    style={{ opacity: isDimmed ? 0.3 : 1 }}
                    onMouseEnter={() => setHovered(slice.category)}
                    onMouseLeave={() => setHovered(null)}
                    onClick={() => handleCategoryClick(slice.category)}
                  />
                );
              })}
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-6">
              <span className="text-[10px] uppercase tracking-wider text-zinc-400 truncate max-w-[108px]">
                {activeSlice ? activeSlice.category : 'Monthly'}
              </span>
              <span className="text-sm font-semibold font-mono-num text-zinc-50 mt-0.5 whitespace-nowrap">
                {formatCurrency(activeSlice ? activeSlice.value : grandTotal, currency, {
                  compact: true,
                })}
              </span>
              {activeSlice && (
                <span className="text-[11px] font-mono-num text-emerald-400">
                  {activeSlice.pct.toFixed(0)}%
                </span>
              )}
            </div>
          </div>

          <div className="flex-1 w-full space-y-2">
            {slices.map((slice) => {
              const isSelected = selectedCategory === slice.category;
              const isHovered = hovered === slice.category;
              return (
                <button
                  type="button"
                  key={slice.category}
                  onMouseEnter={() => setHovered(slice.category)}
                  onMouseLeave={() => setHovered(null)}
                  onClick={() => handleCategoryClick(slice.category)}
                  className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer text-left ${
                    isSelected
                      ? 'bg-emerald-500/15 border border-emerald-500/30'
                      : isHovered
                      ? 'bg-white/[0.06] border border-transparent'
                      : 'hover:bg-white/[0.03] border border-transparent'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: slice.color }}
                    />
                    <span className="text-xs font-medium text-zinc-200 truncate">
                      {slice.category}
                    </span>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0 font-mono-num text-xs">
                    <span className="text-zinc-100 font-medium">
                      {formatCurrency(slice.value, currency)}
                    </span>
                    <span className="text-zinc-500 w-9 text-right">{slice.pct.toFixed(0)}%</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
