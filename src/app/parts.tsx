import { type ComponentProps, type CSSProperties, type ReactNode, type Ref, useEffect, useRef, useState } from 'react';
import { fa } from '../core/digits.ts';
import { TOO_FAST } from '../core/ledger.ts';
import { type Account, type Category, type Group, ME, SOURCES, type Txn } from '../core/model.ts';
import { retype, type Rial, short, toman, words } from '../core/money.ts';
import { addDays, addMonths, type Day, dayLabel, type Month, monthLabel, monthLen, weekday } from '../core/shamsi.ts';
import { hasHour } from '../core/typed.ts';
import { hueOf } from './hues.ts';
import { type IconName, SHAPES } from './shapes.ts';
import { type Data, useStore } from './store.ts';
import { openSheet } from './ui.ts';
import { update } from './update.ts';

/** Drawn in one of five sizes: 14, 16, 20, 22 or 26. A small one has a stronger line, so that all of them look equally heavy. */
export function Icon({ name, size = 22 }: { name: string; size?: 14 | 16 | 20 | 22 | 26 }) {
  const shape = SHAPES[name as IconName] ?? SHAPES.shapes;
  return (
    <svg className="icon" data-icon={name} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={size < 20 ? 2.4 : 2}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" dangerouslySetInnerHTML={{ __html: shape }} />
  );
}

/** A picture on a drop of coloured glass. The colour belongs to the picture, so it is the same everywhere. */
export const Patch = ({ icon, size = 22 }: { icon: string; size?: ComponentProps<typeof Icon>['size'] }) => <span className="patch" data-hue={hueOf(icon)}><Icon name={icon} size={size} /></span>;

/**
 * Says that a newer version is there, wherever changing to it throws nothing away. In the pages of the app it takes up room, so it
 * comes with the next page only: nothing moves away from under a finger.
 */
export function NewVersion({ above = false }: { above?: boolean }) {
  const now = update.use();
  const [before] = useState(() => now);
  const change = above ? now : before;
  return change && <p className="strip"><span>نسخه‌ی تازه آماده است.</span><button type="button" onClick={change}>به‌روز کن</button></p>;
}

/** A row of a settings group. */
export const Item = ({ icon, title, note, children }: { icon: string; title: string; note?: ReactNode; children?: ReactNode }) => (
  <div className="item"><Patch icon={icon} /><div><b>{title}</b>{note && <small>{note}</small>}</div>{children}</div>
);

/** Amounts keep their own direction, so a sign never jumps to the other side. */
export const Money = ({ rial, plus = false }: { rial: Rial; plus?: boolean }) => (
  <bdi dir="ltr" className="num">{plus ? '+' : ''}{toman(rial)}</bdi>
);

/** A balance that can be covered when others can see the screen. */
export function Secret({ children }: { children: ReactNode }) {
  const veil = useStore((s) => s.prefs.veil);
  return veil ? <span className="veil"><span className="away">پنهان است</span><span aria-hidden="true">●●●●●</span></span> : children;
}

/** Each digit drops in when it is typed; the ones before it stay where they are. */
function Digits({ text }: { text: string }) {
  const count = text.replaceAll('٬', '').length;
  const before = useRef(0);
  useEffect(() => void (before.current = count), [count]);
  let n = 0;
  return (
    <bdi dir="ltr" className="num digits" aria-hidden="true">
      {[...text].map((c, i) => {
        if (c === '٬') return <i key={`group${text.length - i}`}>{c}</i>;
        const late = Math.max(0, n - before.current);
        return <b key={n++} style={{ animationDelay: `${late * 45}ms` }}>{c}</b>;
      })}
    </bdi>
  );
}

/** Writes an amount in toman in groups of three while it is typed, and leaves the caret where it was. */
export function TomanField({ value, onChange, ...rest }: Omit<ComponentProps<'input'>, 'value' | 'onChange'> & { value: Rial | null; onChange: (value: Rial | null) => void }) {
  const text = value === null ? '' : toman(value);
  return (
    <input {...rest} inputMode="numeric" enterKeyHint="done" autoComplete="off" dir="ltr" value={text} onChange={({ target, nativeEvent }) => {
      const next = retype(text, target.value, target.selectionStart ?? target.value.length, (nativeEvent as InputEvent).inputType);
      // The same text that React writes a moment later. Written here, the caret keeps its place.
      target.value = next.text;
      target.setSelectionRange(next.caret, next.caret);
      onChange(next.rial);
    }} />
  );
}

/** The amount of an item. The field has no colour and lies exactly over the digits that are seen, so that each of them can drop in. */
export function Amount({ ref, first, value, onChange, onEnter, missed = 0 }: {
  ref: Ref<HTMLInputElement>; first: boolean; value: Rial; onChange: (value: Rial) => void; onEnter: () => void; missed?: number;
}) {
  const text = value ? toman(value) : '';
  return (
    <label className={text ? 'amount' : 'amount zero'} style={text ? { fontSize: `${Math.min(2.75, 35 / text.length)}rem` } : undefined}>
      <span className="typed">
        {text ? <Digits text={text} /> : <span key={missed} className={missed ? 'nope' : undefined} aria-hidden="true">چقدر؟</span>}
        <TomanField ref={ref} data-first={first || undefined} aria-label="مبلغ، به تومان" value={value || null} onChange={(v) => onChange(v ?? 0)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            // Whatever gets the focus now would be pressed by the same key.
            e.preventDefault();
            onEnter();
          }} />
      </span>
      {text && <small aria-hidden="true">تومان</small>}
    </label>
  );
}

/** Nothing costs less than this, so thousands were meant. In rial. */
const FEW = 100_000;

/** The amount, and below it the same in words, so that an extra or missing zero is seen. `known` is an amount that is not asked about, because it was saved before or worked out. */
export function AmountZone({ known, missed, value, onChange, children, ...rest }: ComponentProps<typeof Amount> & { known?: Rial | undefined; missed: number; children?: ReactNode }) {
  const [sure, setSure] = useState<Rial>();
  const few = value > 0 && value < FEW && value !== sure && value !== known;
  const meant = value * 1_000;
  return (
    <div className="zone">
      <Amount {...rest} value={value} onChange={onChange} missed={missed} />
      {few && <button type="button" className="meant" onMouseDown={(e) => e.preventDefault()} onClick={() => { onChange(meant); setSure(meant); }}>یعنی {short(meant)}؟</button>}
      {value > 0 && !few && <p className="amount-words">{words(value)}</p>}
      {!value && missed > 0 && <p className="amount-words warn">اول مبلغ را بزن</p>}
      {children}
    </div>
  );
}

/** Something about an item that is already filled in, and opens to be changed. */
export const Chip = ({ icon, label, text, open, onTap }: { icon: string; label: string; text: string; open: boolean; onTap: () => void }) => (
  <button type="button" className="chip" aria-label={`${label}: ${text}`} aria-expanded={open} onClick={onTap}><Icon name={icon} size={16} /><span>{text}</span></button>
);

/** A few choices in a row; a drop of glass runs to the picked one. A field that is being typed in keeps the focus, and a phone its keyboard. */
export function Kinds<T extends string>({ label, of, value, onPick }: { label: string; of: readonly (readonly [T, string])[]; value: T | null; onPick: (value: T) => void }) {
  const at = of.findIndex(([id]) => id === value);
  return (
    <div className="kinds" role="group" aria-label={label} style={{ '--at': at, '--of': of.length } as CSSProperties} onMouseDown={(e) => e.preventDefault()}>
      {at >= 0 && <span className="here" aria-hidden="true"><i key={at} /></span>}
      {of.map(([id, name]) => <button type="button" key={id} aria-pressed={id === value} onClick={() => onPick(id)}>{name}</button>)}
    </div>
  );
}

export function MoneyInput({ label, value, onChange, placeholder = '۰' }: { label: string; value: Rial | null; onChange: (value: Rial | null) => void; placeholder?: string }) {
  return (
    <label className="field">
      <span>{label}</span>
      <span className="with-unit"><TomanField aria-label={`${label}، به تومان`} placeholder={placeholder} value={value} onChange={onChange} /><small>تومان</small></span>
      {value ? <small className="soft">{words(value)}</small> : null}
    </label>
  );
}

export const MonthSwitch = ({ month, onChange, last }: { month: Month; onChange: (m: Month) => void; last?: Month }) => (
  <div className="months">
    <button type="button" className="round" aria-label="ماهِ قبل" onClick={() => onChange(addMonths(month, -1))}><Icon name="prev" /></button>
    <strong aria-live="polite">{monthLabel(month)}</strong>
    <button type="button" className="round" aria-label="ماهِ بعد" disabled={last !== undefined && month >= last}
      onClick={() => onChange(addMonths(month, 1))}><Icon name="next" /></button>
  </div>
);

/**
 * Share of a whole, as a thread sewn along a line of holes. It never carries the news alone: the words beside it say the same.
 * The window over the thread and the thread itself move against each other, so the stitches lie still while more of them are seen.
 */
export function Thread({ share, over = false, mark, hue }: { share: number; over?: boolean; mark?: number | undefined; hue?: string }) {
  const part = Math.min(1, Math.max(0, share)) * 100;
  return (
    <span className={over ? 'thread-line over' : 'thread-line'} data-hue={hue} aria-hidden="true" style={{ '--part': `${part}%`, '--open': `${100 - part}%` } as CSSProperties}>
      <span className="sewn"><span className="window"><svg className="stitches"><line x1="100%" y1="50%" x2="0" y2="50%" /></svg></span></span>
      <span className="needle-way"><svg className="needle" viewBox="0 0 30 8" width={30} height={8}><path d="M0 4 22 1.5C27 1 30 2.4 30 4s-3 3-8 2.5z" /><path className="hole" d="M22 4h4" /></svg></span>
      {mark !== undefined && <b className="today-mark" style={{ insetInlineStart: `${mark * 100}%` }}><i>امروز</i></b>}
    </span>
  );
}

/** Spending against the days of the month, as a small spirit level. The bubble stays between the lines while both agree. */
export const Level = ({ lead }: { lead: number }) => {
  const far = Math.abs(lead);
  const shift = Math.sign(lead) * (far <= TOO_FAST ? (far / TOO_FAST) * 5 : 6 + Math.min(1, (far - TOO_FAST) / 0.3) * 28);
  return <span className="level" aria-hidden="true"><i style={{ transform: `translateX(${-shift}px)` }} /></span>;
};

const byId = <T extends { id: string }>(list: readonly T[], id: string | undefined): T | undefined => list.find((x) => x.id === id);
export const nameOf = (list: readonly (Account | Category)[], id: string | undefined): string => byId(list, id)?.name ?? 'حذف‌شده';

/** How the app calls somebody when it talks to the user. */
export const calledOf = (group: Group | undefined, id: string | undefined): string => (id === ME ? 'تو' : group?.people.find((p) => p.id === id)?.name ?? '؟');

/** Nobody is told an hour that nobody said. */
const hourOf = (t: Txn, clock: boolean): string => (clock && hasHour(t) ? fa(t.time) : '');

function describeShared(t: Txn, data: Data, clock: boolean): { title: string; sub: string; icon: string } {
  const { group: id, paid, parts, back } = t.shared!;
  const group = byId(data.groups, id);
  const name = group?.name ?? 'دُنگی';
  const [from, ...more] = Object.keys(paid);
  const own = t.amount > 0 ? `${toman(t.amount)} دادی` : more.length ? 'بقیه دادند' : `${calledOf(group, from)} داد`;
  return back
    ? { title: t.kind === 'in' ? `${calledOf(group, from)} پس داد` : `به ${calledOf(group, Object.keys(parts)[0])} دادی`, sub: [name, nameOf(data.accounts, t.accountId), hourOf(t, clock)].filter(Boolean).join('، '), icon: 'swap' }
    : { title: t.note || name, sub: [t.note ? name : '', own, hourOf(t, clock)].filter(Boolean).join('، '), icon: group?.icon ?? 'pizza' };
}

/** What an item is worth to the user: of something that is shared only the own part, whoever paid. */
export const worthOf = (t: Txn): Rial => (t.shared && !t.shared.back ? t.shared.parts[ME] ?? 0 : t.amount);

/** What an item is called, and in a second line where the money came from and when it was. */
export function describe(t: Txn, data: Data, clock = true): { title: string; sub: string; icon: string } {
  if (t.shared) return describeShared(t, data, clock);
  const account = nameOf(data.accounts, t.accountId);
  const kind = t.kind === 'move'
    ? { name: `${account} به ${nameOf(data.accounts, t.toId)}`, icon: 'swap' }
    : t.kind === 'in'
      ? t.source === 'refund'
        ? { name: `برگشتِ پول، ${nameOf(data.categories, t.categoryId)}`, icon: 'undo' }
        : byId(SOURCES, t.source) ?? { name: 'هنوز نگفته‌ای از کجا', icon: 'clock' }
      : byId(data.categories, t.categoryId) ?? { name: 'هنوز اسم ندارد', icon: 'clock' };
  const where = t.kind === 'move' ? ['جابه‌جایی', t.fee ? `کارمزد ${toman(t.fee)}` : ''] : [t.note ? kind.name : '', account];
  return { title: t.note || kind.name, sub: [...where, hourOf(t, clock)].filter(Boolean).join('، '), icon: kind.icon };
}

/** One line of the receipt. With `today` it says the day, and then the clock would be too much. A fresh one is printed onto the paper. */
export function TxnRow({ txn, data, today, fresh = false }: { txn: Txn; data: Data; today?: Day; fresh?: boolean }) {
  const { title, sub, icon } = describe(txn, data, !today);
  return (
    <button type="button" className={`row ${txn.kind}`} data-fresh={fresh || undefined} onClick={() => openSheet({ kind: txn.shared ? 'cost' : 'entry', id: txn.id })}>
      <Patch icon={icon} />
      <span className="row-main"><b>{title}</b><small>{today ? `${dayLabel(txn.day, today)}، ` : ''}{sub}</small></span>
      <span className="row-end"><Money rial={worthOf(txn)} plus={txn.kind === 'in'} /></span>
    </button>
  );
}

/** Seven columns from Saturday. The cell itself is up to the caller. */
export function MonthGrid({ month, render }: { month: Month; render: (day: Day, date: number) => ReactNode }) {
  const first = `${month}-01`;
  return (
    <div className="grid-month">
      {['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'].map((d) => <span key={d} className="grid-head" aria-hidden="true">{d}</span>)}
      {Array.from({ length: weekday(first) }, (_, i) => <span key={`b${i}`} />)}
      {Array.from({ length: monthLen(month) }, (_, i) => render(addDays(first, i), i + 1))}
    </div>
  );
}

export interface Tile { id: string; name: string; icon: string }

export const usableTiles = (data: Data, current?: string): Tile[] => data.categories.filter((c) => !c.hidden || c.id === current);

/** One tap answers the question. `wave` lets the pictures call for that tap once. */
export function Tiles({ items, picked, wave = false, onPick }: { items: readonly Tile[]; picked?: string | undefined; wave?: boolean; onPick: (id: string) => void }) {
  const [tapped, setTapped] = useState<string | null>(null);
  useEffect(() => {
    if (tapped === null) return;
    const timer = setTimeout(() => setTapped(null), 700);
    return () => clearTimeout(timer);
  }, [tapped]);
  return (
    <div className="tiles" data-wave={wave || undefined} style={{ '--columns': items.length < 7 ? 3 : items.length < 13 ? 4 : 5 } as CSSProperties}>
      {items.map((t, n) => (
        <button type="button" key={t.id} className="tile" style={{ '--n': n } as CSSProperties} aria-pressed={picked === undefined ? undefined : picked === t.id} data-play={tapped === t.id || undefined}
          onClick={() => { setTapped(t.id); onPick(t.id); }}>
          <Patch icon={t.icon} size={22} /><span>{t.name}</span>
        </button>
      ))}
    </div>
  );
}
