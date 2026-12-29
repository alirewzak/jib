import { useState } from 'react';
import { fa } from '../core/digits.ts';
import { balances } from '../core/ledger.ts';
import type { Account } from '../core/model.ts';
import { short } from '../core/money.ts';
import { addDays, addMonths, type Day, dayLabel, type Moment, monthLabel, monthOf } from '../core/shamsi.ts';
import { Icon, MonthGrid, Secret } from './parts.tsx';
import type { Data } from './store.ts';

export function AccountPick({ data, picked, onPick }: { data: Data; picked: string | undefined; onPick: (id: string) => void }) {
  const money = balances(data.accounts, data.txns);
  return (
    <div className="choices">
      {data.accounts.filter((a) => a.active || a.id === picked).map((a) => (
        <button type="button" key={a.id} aria-pressed={a.id === picked} onClick={() => onPick(a.id)}>
          <b>{a.name}</b><small><Secret>{short(money.get(a.id)!)} تومان</Secret></small>
        </button>
      ))}
    </div>
  );
}

/** Tells that something leaves the balance alone: it was before the first one, or before the user typed in what was really there. */
export function StaysSame({ account, at, typed }: { account: Account | undefined; at: Moment; typed: unknown }) {
  const isEarly = Boolean(account && `${at.day} ${at.time}` < account.openedAt);
  if (!isEarly && !typed) return null;
  return (
    <p className="hint">
      {isEarly ? `این ${account!.openedAt.startsWith(at.day) ? 'ساعت' : 'روز'} پیش از شروعِ برنامه است` : 'بعد از این، موجودیِ واقعیِ حساب را خودت نوشته‌ای'}؛ در فهرست می‌آید ولی پولِ حساب را عوض نمی‌کند.
    </p>
  );
}

export function DayPick({ day, time, today, onPick }: { day: Day; time: string; today: Day; onPick: (day: Day, time: string) => void }) {
  const [month, setMonth] = useState(monthOf(day));
  return (
    <div className="day-pick">
      <div className="quick">
        {[0, 1, 2].map((back) => {
          const d = addDays(today, -back);
          return <button type="button" key={d} aria-pressed={d === day} onClick={() => onPick(d, time)}>{back === 2 ? 'پریروز' : dayLabel(d, today)}</button>;
        })}
        <label>ساعت <input type="time" value={time} onChange={(e) => e.target.value && onPick(day, e.target.value)} /></label>
      </div>
      <div className="months small">
        <button type="button" className="round" aria-label="ماهِ قبل" onClick={() => setMonth(addMonths(month, -1))}><Icon name="prev" size={20} /></button>
        <strong>{monthLabel(month)}</strong>
        <button type="button" className="round" aria-label="ماهِ بعد" disabled={month >= monthOf(today)} onClick={() => setMonth(addMonths(month, 1))}><Icon name="next" size={20} /></button>
      </div>
      <MonthGrid month={month} render={(d, date) => (
        <button type="button" key={d} className="date" aria-label={dayLabel(d, today)} aria-pressed={d === day} disabled={d > today} onClick={() => onPick(d, time)}>{fa(date)}</button>
      )} />
    </div>
  );
}
