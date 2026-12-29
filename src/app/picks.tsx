import { useState } from 'react';
import { toldAlready } from '../core/change.ts';
import { fa } from '../core/digits.ts';
import { balances } from '../core/ledger.ts';
import type { Account, Txn } from '../core/model.ts';
import { short, toman } from '../core/money.ts';
import { addDays, addMonths, type Day, dayLabel, type Moment, monthLabel, monthOf, now } from '../core/shamsi.ts';
import { hasHour, placed } from '../core/typed.ts';
import { Icon, MonthGrid, nameOf, Secret } from './parts.tsx';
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

/** What the user has said about these two items. */
interface Said { same?: { of: string; is: boolean }; part?: { of: string; is: boolean } }
interface Known { told: Txn | null; isSame: boolean; gap: Txn | null; isPart: boolean; time: string }
type What = Pick<Txn, 'kind' | 'accountId' | 'toId' | 'amount' | 'fee'>;

/**
 * Something new that is written down by hand may be known already: a message has told it, or it is a part of a difference that nobody
 * has explained yet. The app begins with what is more likely, and the user can say that it is not so.
 */
export function useKnown(data: Data): { look: (t: What, day: Day, hour?: string) => Known; ask: (known: Known) => React.ReactNode } {
  const [said, setSaid] = useState<Said>({});
  const look = (t: What, day: Day, hour?: string): Known => {
    const found = toldAlready({ ...t, day, ...(hour ? { time: hour } : {}) }, data.txns);
    const isSame = found !== null && (said.same?.of === found.told.id ? said.same.is : found.isSame);
    const free = placed(t, day, now(), data.accounts, data.typed, null);
    const at = free.gap && said.part?.of === free.gap.id ? placed(t, day, now(), data.accounts, data.typed, said.part.is) : free;
    return { told: found?.told ?? null, isSame, gap: isSame || hour ? null : at.gap, isPart: at.isPart, time: isSame ? found.told.time : hour ?? at.time };
  };
  const ask = ({ told, isSame, gap, isPart }: Known): React.ReactNode => {
    const name = told && (told.note ?? (told.categoryId && nameOf(data.categories, told.categoryId)));
    return (
      <>
        {told && (
          <label className="check"><input type="checkbox" checked={isSame} onChange={(e) => setSaid({ ...said, same: { of: told.id, is: e.target.checked } })} />
            <span>همان{name && ` «${name}»`} است که پیامکش {hasHour(told) && `ساعتِ ${fa(told.time)} `}آمد<small>{isSame ? 'با همان یکی می‌شود و دو بار حساب نمی‌شود.' : 'اگر همان است تیک بزن، وگرنه دو بار حساب می‌شود.'}</small></span></label>
        )}
        {gap && (
          <label className="check"><input type="checkbox" checked={isPart} onChange={(e) => setSaid({ ...said, part: { of: gap.id, is: e.target.checked } })} />
            <span>جزوِ همان {toman(gap.amount)} تومانی است که {gap.kind === 'out' ? 'کم' : 'زیاد'} بود<small>عددی که خودت برای {nameOf(data.accounts, gap.accountId)} نوشتی عوض نمی‌شود.</small></span></label>
        )}
      </>
    );
  };
  return { look, ask };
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
