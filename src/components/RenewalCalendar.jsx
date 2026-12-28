import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { convertAmount, formatCurrency } from '../lib/format.js';

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

export default function RenewalCalendar({ subscriptions, currency = 'USD', fxRates }) {
  const now = new Date();
  const [viewYear, setViewYear] = useState(now.getFullYear());
  const [viewMonth, setViewMonth] = useState(now.getMonth()); // 0-indexed
  const [selectedDay, setSelectedDay] = useState(null);

  const active = useMemo(
    () => subscriptions.filter((s) => s.status !== 'paused' && s.nextBillingDate),
    [subscriptions]
  );

  const monthLabel = useMemo(
    () =>
      new Date(Date.UTC(viewYear, viewMonth, 1)).toLocaleDateString('en-US', {
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
      }),
    [viewYear, viewMonth]
  );

  const { daysInMonth, firstWeekday, byDay } = useMemo(() => {
    const dim = new Date(Date.UTC(viewYear, viewMonth + 1, 0)).getUTCDate();
    const first = new Date(Date.UTC(viewYear, viewMonth, 1)).getUTCDay();
    const map = new Map();

    const ymPrefix = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}`;

    for (const sub of active) {
      const dateStr = sub.nextBillingDate;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) continue;

      if (dateStr.startsWith(ymPrefix)) {
        const day = parseInt(dateStr.slice(8, 10), 10);
        if (!map.has(day)) map.set(day, []);
        map.get(day).push(sub);
      } else if (sub.cadence === 'monthly') {
        // Project monthly renewals onto the viewed month for forward planning
        const subDate = new Date(`${dateStr}T00:00:00Z`);
        const viewedStart = new Date(Date.UTC(viewYear, viewMonth, 1));
        if (viewedStart > subDate) {
          const day = Math.min(parseInt(dateStr.slice(8, 10), 10), dim);
          if (!map.has(day)) map.set(day, []);
          map.get(day).push(sub);
        }
      }
    }

    return { daysInMonth: dim, firstWeekday: first, byDay: map };
  }, [active, viewYear, viewMonth]);

  function prevMonth() {
    setSelectedDay(null);
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  }

  function nextMonth() {
    setSelectedDay(null);
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  }

  const todayYear = now.getFullYear();
  const todayMonth = now.getMonth();
  const todayDay = now.getDate();

  const selectedItems = selectedDay ? byDay.get(selectedDay) || [] : [];

  return (
    <div className="space-y-3">
      {/* Month Navigation */}
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-zinc-200">{monthLabel}</span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={prevMonth}
            aria-label="Previous month"
            className="p-1 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={nextMonth}
            aria-label="Next month"
            className="p-1 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Calendar Grid */}
      <div className="grid grid-cols-7 gap-1 text-center">
        {WEEKDAYS.map((d) => (
          <div key={d} className="text-[10px] font-medium text-zinc-500 pb-1">
            {d}
          </div>
        ))}
        {Array.from({ length: firstWeekday }).map((_, i) => (
          <div key={`pad-${i}`} />
        ))}
        {Array.from({ length: daysInMonth }).map((_, idx) => {
          const day = idx + 1;
          const items = byDay.get(day) || [];
          const hasItems = items.length > 0;
          const isToday = viewYear === todayYear && viewMonth === todayMonth && day === todayDay;
          const isSelected = selectedDay === day;

          return (
            <button
              type="button"
              key={day}
              onClick={() => setSelectedDay(isSelected ? null : day)}
              className={`relative h-8 rounded-lg text-[11px] font-mono-num flex flex-col items-center justify-center transition-colors cursor-pointer ${
                isSelected
                  ? 'bg-emerald-400 text-zinc-950 font-bold'
                  : hasItems
                  ? 'bg-emerald-500/15 text-emerald-200 border border-emerald-500/30 hover:bg-emerald-500/25'
                  : isToday
                  ? 'bg-white/[0.08] text-zinc-100 border border-white/[0.15]'
                  : 'text-zinc-400 hover:bg-white/[0.04]'
              }`}
            >
              <span>{day}</span>
              {hasItems && (
                <span
                  className={`w-1.5 h-1.5 rounded-full mt-0.5 ${
                    isSelected
                      ? 'bg-zinc-950'
                      : items.length > 1
                      ? 'bg-amber-400'
                      : 'bg-emerald-400'
                  }`}
                />
              )}
            </button>
          );
        })}
      </div>

      {/* Selected Day Details */}
      {selectedDay && (
        <div className="rounded-xl bg-white/[0.03] border border-white/[0.07] p-3 space-y-2">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-semibold text-zinc-200">
              {monthLabel.split(' ')[0]} {selectedDay}
            </span>
            <span className="text-zinc-400">
              {selectedItems.length} renewal{selectedItems.length === 1 ? '' : 's'}
            </span>
          </div>
          {selectedItems.length === 0 ? (
            <div className="text-[11px] text-zinc-500">No renewals scheduled on this day.</div>
          ) : (
            <div className="space-y-1.5">
              {selectedItems.map((sub) => {
                const converted = convertAmount(
                  sub.amount,
                  sub.currency || currency,
                  currency,
                  fxRates
                );
                return (
                  <div key={sub.id} className="flex items-center justify-between text-xs">
                    <span className="text-zinc-200 truncate">{sub.name}</span>
                    <span className="font-mono-num font-semibold text-emerald-300 shrink-0 ml-2">
                      {formatCurrency(converted, currency)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
