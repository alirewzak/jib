import { useRef, useState } from 'react';
import { fa } from '../core/digits.ts';
import { balances, frequent, unnamed } from '../core/ledger.ts';
import { type Account, MISC_ID, type Source, SOURCES, type Txn } from '../core/model.ts';
import { type Rial, short, toman, words } from '../core/money.ts';
import { addDays, addMonths, type Day, dayLabel, monthLabel, monthOf, now } from '../core/shamsi.ts';
import { Jib } from './mascot.tsx';
import { Amount, Icon, Kinds, Money, MonthGrid, nameOf, Patch, Secret, Sheet, Tiles, type Tile, TomanField } from './parts.tsx';
import { recordTxn, showMoved } from './record.ts';
import { change, type Data, useData, useStore } from './store.ts';
import { closeSheet, openSheet, say, useSave } from './ui.ts';

/** One of the side questions, or none: then the pictures are there to tap. */
type Panel = 'none' | 'from' | 'to' | 'day' | 'note' | 'fee';

/** Nothing costs less than this, so thousands were meant. In rial. */
const FEW = 100_000;

const LATER: Tile = { id: '', name: 'بعداً می‌گویم', icon: 'clock' };
const KINDS: readonly [Txn['kind'], string][] = [['out', 'خرج کردم'], ['in', 'پول آمد'], ['move', 'جابه‌جا کردم']];

const usableTiles = (data: Data, current?: string): Tile[] => data.categories.filter((c) => !c.hidden || c.id === current);

function AccountPick({ data, picked, onPick }: { data: Data; picked: string | undefined; onPick: (id: string) => void }) {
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

function DayPick({ day, time, today, onPick }: { day: Day; time: string; today: Day; onPick: (day: Day, time: string) => void }) {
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
        <button type="button" className="round" aria-label="ماهِ قبل" onClick={() => setMonth(addMonths(month, -1))}><Icon name="prev" size={18} /></button>
        <strong>{monthLabel(month)}</strong>
        <button type="button" className="round" aria-label="ماهِ بعد" disabled={month >= monthOf(today)} onClick={() => setMonth(addMonths(month, 1))}><Icon name="next" size={18} /></button>
      </div>
      <MonthGrid month={month} render={(d, date) => (
        <button type="button" key={d} className="date" aria-label={dayLabel(d, today)} aria-pressed={d === day} disabled={d > today} onClick={() => onPick(d, time)}>{fa(date)}</button>
      )} />
    </div>
  );
}

/** Amount first, then one tap on what it was for. That tap saves. An old item is changed in the same place. */
export function EntrySheet({ id, day: onDay }: { id?: string | undefined; day?: Day | undefined }) {
  const data = useData();
  const today = useStore((s) => s.today);
  const lastAccount = useStore((s) => s.prefs.lastAccount);
  const [old] = useState(() => data.txns.find((t) => t.id === id));
  const active = data.accounts.filter((a) => a.active);

  const [kind, setKind] = useState<Txn['kind']>(old?.kind ?? 'out');
  const [amount, setAmount] = useState<Rial>(old?.amount ?? 0);
  /** An amount that is not asked about: saved before, or just confirmed. */
  const [sure, setSure] = useState(old?.amount);
  const [fee, setFee] = useState<Rial | null>(old?.fee ?? null);
  const [accountId, setAccountId] = useState(old?.accountId ?? (active.find((a) => a.id === lastAccount) ?? active[0])?.id ?? '');
  const [toId, setToId] = useState(old?.toId ?? active.find((a) => a.id !== accountId)?.id ?? '');
  const [day, setDay] = useState(old?.day ?? onDay ?? today);
  const [time, setTime] = useState(old?.time ?? (onDay && onDay !== today ? '12:00' : now().time));
  const [timed, setTimed] = useState(Boolean(old));
  const [note, setNote] = useState(old?.note ?? '');
  const [early, setEarly] = useState(Boolean(old?.early));
  const [categoryId, setCategoryId] = useState(old?.categoryId);
  const [source, setSource] = useState<Source | undefined>(old?.source);
  const [panel, setPanel] = useState<Panel>('none');
  /** How many times saving was tried with something missing. */
  const [asked, setAsked] = useState(0);
  const saving = useSave();

  const field = useRef<HTMLInputElement>(null);
  const type = (): void => field.current!.focus({ preventScroll: true });
  /** Back from a side question. As long as there is no amount, that is what comes next. */
  const back = (): void => {
    setPanel('none');
    if (!amount) type();
  };
  const main = panel === 'none';
  const few = amount > 0 && amount < FEW && amount !== sure;

  const opened = data.accounts.find((a) => a.id === accountId)?.openedAt.slice(0, 10) ?? '';
  /** On the first day itself only the user knows whether it was before the balance was typed in. */
  const before = early && kind !== 'move' && day === opened;
  const save = (what: Partial<Txn>): void => {
    if (!amount) type();
    if (!amount || (kind === 'move' && accountId === toId) || (kind === 'in' && what.source === 'refund' && !what.categoryId)) return setAsked(asked + 1);
    const cost = kind === 'move' ? fee ?? 0 : 0;
    const to = kind === 'move' ? toId : undefined;
    // What the bank said was left holds only for that account at that moment.
    const elsewhere = old && (old.kind !== kind || old.accountId !== accountId || old.toId !== to || old.day !== day || old.time !== time);
    const fields = {
      kind, accountId, amount, day, time,
      toId: to,
      fee: cost || undefined,
      note: note.trim() || undefined,
      early: before ? true as const : undefined,
      source: kind === 'in' ? what.source : undefined,
      categoryId: kind === 'move' ? (cost ? MISC_ID : undefined) : what.categoryId || undefined,
    };
    saving(async () => {
      if (!old) return recordTxn(fields);
      await change<Txn>([old, { ...fields, ...(elsewhere ? { left: undefined, toLeft: undefined } : {}) }]);
      say('تغییر ذخیره شد');
    });
  };
  const remove = (): void => saving(async () => {
    await change<Txn>([old!, { deleted: true }]);
    showMoved(old!, true);
    say('پاک شد', { icon: 'trash', undo: () => void change<Txn>([old!, { deleted: undefined }]).then(() => showMoved(old!), () => {}) });
  });

  const pickCategory = (picked: string): void => (old ? setCategoryId(picked) : save({ categoryId: picked, source: 'refund' }));
  const pickSource = (picked: string): void => {
    setSource(picked as Source);
    if (!old && picked !== 'refund') save({ source: picked as Source });
  };
  const often = !old && kind === 'out' ? frequent(data.txns, today).filter((f) => active.some((a) => a.id === f.accountId)) : [];
  const chip = (to: Panel, icon: string, text: string, label: string) => (
    <button type="button" className="chip" aria-label={`${label}: ${text}`} aria-expanded={panel === to} onClick={() => setPanel(main ? to : 'none')}>
      <Icon name={icon} size={17} /><span>{text}</span>
    </button>
  );

  return (
    <Sheet tall title={old ? 'ویرایش' : 'چی شد؟'} onClose={closeSheet} head={
      <Kinds label="نوع" value={kind} onPick={(k) => { setKind(k); setPanel('none'); }} of={KINDS.filter(([k]) => k !== 'move' || active.length > 1 || old?.kind === 'move')} />
    } foot={(old || kind === 'move') && (
      <>
        {old && <button type="button" className="plain danger" onClick={remove}><Icon name="trash" size={19} />پاک کن</button>}
        <button type="button" className="main" onClick={() => save({ categoryId, source })}>{old ? 'ذخیره' : 'ثبتِ جابه‌جایی'}</button>
      </>
    )}>
      <div className="zone">
        <Amount ref={field} first={!old} value={amount} onChange={setAmount} missed={asked}
          onEnter={() => (old || kind === 'move' ? save({ categoryId, source }) : field.current!.closest('dialog')!.querySelector<HTMLElement>('.tile')?.focus())} />
        {few && <button type="button" className="meant" onMouseDown={(e) => e.preventDefault()} onClick={() => { setAmount(amount * 1_000); setSure(amount * 1_000); }}>یعنی {short(amount * 1_000)}؟</button>}
        {amount > 0 && !few && <p className="amount-words">{words(amount)}</p>}
        {!amount && asked > 0 && <p className="amount-words warn">اول مبلغ را بزن</p>}
        {main && !amount && !asked && often.length > 0 && (
          <div className="often">
            {often.map((f) => (
              <button type="button" key={`${f.categoryId}${f.amount}${f.note}`} onClick={() => saving(() => recordTxn({ kind: 'out', day, time, ...f }))}>
                <Patch icon={data.categories.find((c) => c.id === f.categoryId)?.icon ?? 'shapes'} size={14} />
                {f.note ?? nameOf(data.categories, f.categoryId)}، {short(f.amount)}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="chips">
        {chip('from', 'wallet', nameOf(data.accounts, accountId), kind === 'in' ? 'به حسابِ' : 'از حسابِ')}
        {kind === 'move' && chip('to', 'next', nameOf(data.accounts, toId), 'به حسابِ')}
        {chip('day', 'calendar', `${dayLabel(day, today)}${before ? '، قبل از شروع' : timed ? `، ${fa(time)}` : ''}`, 'زمان')}
        {kind === 'move'
          ? chip('fee', 'tag', fee ? `کارمزد ${toman(fee)}` : 'کارمزد', 'کارمزد')
          : chip('note', 'note', note.trim() || 'یادداشت', 'یادداشت')}
      </div>
      {kind !== 'move' && day < opened && <p className="hint">این روز پیش از شروعِ برنامه است؛ در خرج‌ها می‌آید ولی پولِ حساب را عوض نمی‌کند.</p>}
      {kind === 'move' && asked > 0 && accountId === toId && <p className="hint warn">دو حسابِ متفاوت انتخاب کن.</p>}

      {main && !old && kind !== 'move' && <p className="ask-for">{kind === 'out' ? 'برای چی بود؟' : 'از کجا آمد؟'} یکی را بزن تا ثبت شود.</p>}
      {main && kind === 'out' && <Tiles wave={!old && amount > 0} items={old ? usableTiles(data, categoryId) : [...usableTiles(data), LATER]} picked={old ? categoryId ?? '' : undefined} onPick={pickCategory} />}
      {main && kind === 'in' && <Tiles wave={!old && amount > 0} items={SOURCES} picked={source ?? ''} onPick={pickSource} />}
      {main && kind === 'in' && source === 'refund' && (
        <>
          <p key={asked} className={asked && amount && !categoryId ? 'ask small warn nope' : 'ask small'}>پولِ کدام خرید برگشت؟</p>
          <Tiles items={usableTiles(data, categoryId)} picked={old ? categoryId ?? '' : undefined} onPick={pickCategory} />
        </>
      )}

      <div className="panel">
        {panel === 'from' && <AccountPick data={data} picked={accountId} onPick={(a) => { setAccountId(a); back(); }} />}
        {panel === 'to' && <AccountPick data={data} picked={toId} onPick={(a) => { setToId(a); back(); }} />}
        {panel === 'day' && <DayPick day={day} time={time} today={today} onPick={(d, t) => { setDay(d); setTime(t); if (t !== time) setTimed(true); if (d !== day) back(); }} />}
        {panel === 'day' && kind !== 'move' && day === opened && (
          <label className="check"><input type="checkbox" checked={early} onChange={(e) => { setEarly(e.target.checked); back(); }} />
            <span>قبل از شروعِ برنامه بوده؛ پولِ حساب را عوض نکن</span></label>
        )}
        {(panel === 'note' || panel === 'fee') && (
          <form className="note" onSubmit={(e) => { e.preventDefault(); back(); }}>
            {panel === 'note'
              ? <input autoFocus aria-label="یادداشت" value={note} maxLength={120} placeholder="مثلاً ناهار با همکارها" onChange={(e) => setNote(e.target.value)} />
              : <TomanField autoFocus aria-label="کارمزد، به تومان" placeholder="کارمزد، به تومان" value={fee} onChange={setFee} />}
            <button type="submit" className="main">تمام</button>
          </form>
        )}
      </div>
    </Sheet>
  );
}

const placeOf = (accounts: Account[], t: Txn, today: Day): string => `${dayLabel(t.day, today)}، ${fa(t.time)}، ${nameOf(accounts, t.accountId)}`;

/** Asks about the unnamed items one after the other: those that have just come first, because they are still remembered. */
export function NameSheet({ first = [] }: { first?: readonly string[] | undefined }) {
  const data = useData();
  const today = useStore((s) => s.today);
  const [skipped, setSkipped] = useState<readonly string[]>([]);
  const all = unnamed(data.txns).filter((t) => !skipped.includes(t.id));
  const list = [...all.filter((t) => first.includes(t.id)), ...all.filter((t) => !first.includes(t.id))];
  const t = list[0];
  if (!t) {
    return (
      <Sheet title="تمام شد" onClose={closeSheet} foot={<button type="button" className="main" onClick={closeSheet}>باشد</button>}>
        <div className="finish"><Jib mood={skipped.length ? 'glad' : 'joy'} /></div>
        <p className="ask">{skipped.length ? `${fa(skipped.length)} مورد را رد کردی؛ هر وقت خواستی از صفحه‌ی اول بگو.` : 'همه‌ی خرج‌ها اسم دارند.'}</p>
      </Sheet>
    );
  }
  /** Bought there for the first time: where this one goes, the next ones go by themselves. */
  const newShop = t.kind === 'out' && t.note && t.sms && !data.txns.some((o) => o.note === t.note && o.categoryId);
  const answer = async (patch: Partial<Txn>): Promise<void> => {
    await change<Txn>([t, patch]);
    if (list.length === 1 && !skipped.length) {
      closeSheet();
      say('همه‌ی خرج‌ها اسم دارند', { icon: 'check' });
    }
  };
  return (
    <Sheet title={list.length > 1 ? `${fa(list.length)} مورد مانده` : 'همین یکی مانده'} onClose={closeSheet} foot={
      <>
        <button type="button" className="plain" onClick={() => openSheet({ kind: 'entry', id: t.id })}><Icon name="note" size={19} />تغییر</button>
        <button type="button" className="plain" onClick={() => setSkipped([...skipped, t.id])}>فعلاً رد شو</button>
      </>
    }>
      <div key={t.id} className="slip receipt">
        <p className="ask"><b><Money rial={t.amount} /> تومان</b>{t.note && <strong>{t.note}</strong>}{t.kind === 'out' ? 'برای چی بود؟' : 'از کجا آمد؟'}</p>
        <p className="ask-sub">{placeOf(data.accounts, t, today)}</p>
      </div>
      <Tiles items={t.kind === 'out' ? usableTiles(data) : SOURCES.filter((s) => s.id !== 'refund')}
        onPick={(picked) => void answer(t.kind === 'out' ? { categoryId: picked } : { source: picked as Source })} />
      {newShop && <p className="hint">خریدهای بعدیِ «{t.note}» را خودم همان‌جا می‌گذارم.</p>}
    </Sheet>
  );
}
