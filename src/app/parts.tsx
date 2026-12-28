import { type ComponentProps, createContext, type CSSProperties, type PointerEvent, type ReactNode, type Ref, useContext, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { fa } from '../core/digits.ts';
import { TOO_FAST } from '../core/ledger.ts';
import { type Account, type Category, SOURCES, type Txn } from '../core/model.ts';
import { retype, type Rial, toman, words } from '../core/money.ts';
import { addDays, addMonths, type Day, dayLabel, type Month, monthLabel, monthLen, weekday } from '../core/shamsi.ts';
import { hueOf } from './hues.ts';
import { focusOnTheWay } from './keyboard.ts';
import { type IconName, SHAPES } from './shapes.ts';
import { type Data, useStore } from './store.ts';
import { openSheet } from './ui.ts';

export function Icon({ name, size = 22 }: { name: string; size?: number }) {
  const shape = SHAPES[name as IconName] ?? SHAPES.shapes;
  return (
    <svg className="icon" data-icon={name} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" dangerouslySetInnerHTML={{ __html: shape }} />
  );
}

/** A picture on a coloured patch of cloth. The colour belongs to the picture, so it is the same everywhere. */
export const Patch = ({ icon, size = 21 }: { icon: string; size?: number }) => <span className="patch" data-hue={hueOf(icon)}><Icon name={icon} size={size} /></span>;

/** Amounts keep their own direction, so a sign never jumps to the other side. */
export const Money = ({ rial, plus = false }: { rial: Rial; plus?: boolean }) => (
  <bdi dir="ltr" className="num">{plus ? '+' : ''}{toman(rial)}</bdi>
);

/** A balance that can be covered when others can see the screen. */
export function Secret({ children }: { children: ReactNode }) {
  const veil = useStore((s) => s.prefs.veil);
  return veil ? <span className="veil"><span className="away">پنهان است</span><span aria-hidden="true">●●●●●</span></span> : children;
}

const Leaving = createContext(false);
export const useLeaving = (): boolean => useContext(Leaving);
const LEAVES_FOR = 280;

/** Keeps something on the screen for a moment after it was closed, so that it can be seen leaving. */
export function Linger<T>({ of, children }: { of: T | null; children: (value: T) => ReactNode }) {
  // Each opening is a turn of its own: opened again while still leaving, it starts afresh.
  const [{ last, shown, turn }, set] = useState({ last: of, shown: of, turn: 0 });
  if (last !== of) set({ last: of, shown: of ?? shown, turn: of === null ? turn : turn + 1 });
  useEffect(() => {
    if (of !== null || shown === null) return;
    const timer = setTimeout(() => set((s) => ({ ...s, shown: null })), LEAVES_FOR);
    return () => clearTimeout(timer);
  }, [of, shown]);
  const value = of ?? shown;
  return value === null ? null : <Leaving key={turn} value={of === null}>{children(value)}</Leaving>;
}

const PULLED_FAR = 110;
const PULLED_FAST = 0.6;

/** A field marked `data-first` is what the sheet was opened for: it gets the focus. */
export function Sheet({ title, head, onClose, children, foot }: {
  title: string; head?: ReactNode; onClose: () => void; children: ReactNode; foot?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const leaving = useLeaving();
  // At once, while the tap that opened it still counts: only then does a phone bring up its keyboard.
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    const field = dialog.querySelector<HTMLElement>('[data-first]');
    if (field) focusOnTheWay(field);
    else dialog.querySelector('h2')!.focus();
    return () => dialog.close();
  }, []);
  useEffect(() => { if (leaving) ref.current!.close(); }, [leaving]);

  /** Pulling the top edge down closes it, as people are used to on a phone. */
  const pull = (e: PointerEvent<HTMLElement>): void => {
    if (e.pointerType === 'mouse' || (e.target as HTMLElement).closest('button')) return;
    const { style } = ref.current!;
    const { currentTarget: edge, clientY: from, timeStamp: begun } = e;
    edge.setPointerCapture(e.pointerId);
    style.transitionDuration = '0s';
    const move = (m: globalThis.PointerEvent): void => void (style.translate = `0 ${Math.max(0, m.clientY - from)}px`);
    const end = (u: globalThis.PointerEvent): void => {
      edge.removeEventListener('pointermove', move);
      edge.removeEventListener('pointerup', end);
      edge.removeEventListener('pointercancel', end);
      style.transitionDuration = '';
      const far = u.type === 'pointerup' ? u.clientY - from : 0;
      if (far > PULLED_FAR || (far > 30 && far / (u.timeStamp - begun) > PULLED_FAST)) onClose();
      else style.translate = '';
    };
    edge.addEventListener('pointermove', move);
    edge.addEventListener('pointerup', end);
    edge.addEventListener('pointercancel', end);
  };
  return (
    <dialog ref={ref} className="sheet" aria-labelledby={id}
      onCancel={(e) => { e.preventDefault(); onClose(); }} onPointerDown={(e) => { if (e.target === ref.current) onClose(); }}>
      <div className="sheet-in">
        <header className="sheet-head" onPointerDown={pull}>
          <h2 id={id} tabIndex={-1} className={head ? 'away' : ''}>{title}</h2>
          {head}
          <button type="button" className="round" aria-label="بستن" onClick={onClose}><Icon name="x" /></button>
        </header>
        <div className="sheet-body">{children}</div>
        {foot && <footer className="sheet-foot">{foot}</footer>}
      </div>
    </dialog>
  );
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
    <label className={text ? 'amount' : 'amount zero'} style={text ? { fontSize: `${Math.min(2.9, 35 / text.length)}rem` } : undefined}>
      <span className="typed">
        {text ? <Digits text={text} /> : <span key={missed} className={missed ? 'nope' : undefined} aria-hidden="true">چقدر؟</span>}
        <TomanField ref={ref} data-first={first || undefined} aria-label="مبلغ، به تومان" value={value || null} onChange={(v) => onChange(v ?? 0)}
          onKeyDown={(e) => { if (e.key === 'Enter') onEnter(); }} />
      </span>
      {text && <small aria-hidden="true">تومان</small>}
    </label>
  );
}

/** A few choices in a row; a drop of glass runs to the picked one. A field that is being typed in keeps the focus, and a phone its keyboard. */
export function Kinds<T extends string>({ label, of, value, onPick }: { label: string; of: readonly (readonly [T, string])[]; value: T; onPick: (value: T) => void }) {
  const at = Math.max(0, of.findIndex(([id]) => id === value));
  return (
    <div className="kinds" role="group" aria-label={label} style={{ '--at': at, '--of': of.length } as CSSProperties} onMouseDown={(e) => e.preventDefault()}>
      <span className="here" aria-hidden="true"><i key={at} /></span>
      {of.map(([id, name]) => <button type="button" key={id} aria-pressed={id === value} onClick={() => onPick(id)}>{name}</button>)}
    </div>
  );
}

export function MoneyInput({ label, value, onChange }: { label: string; value: Rial | null; onChange: (value: Rial | null) => void }) {
  return (
    <label className="field">
      <span>{label}</span>
      <span className="with-unit"><TomanField aria-label={`${label}، به تومان`} placeholder="۰" value={value} onChange={onChange} /><small>تومان</small></span>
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

/** Share of a whole, as a thread sewn along a line of holes. It never carries the news alone: the words beside it say the same. */
export function Thread({ share, over = false, mark, hue }: { share: number; over?: boolean; mark?: number | undefined; hue?: string }) {
  const part = Math.min(1, Math.max(0, share)) * 100;
  return (
    <span className={over ? 'thread-line over' : 'thread-line'} data-hue={hue} aria-hidden="true" style={{ '--part': `${part}%` } as CSSProperties}>
      <svg className="sewn"><line x1="100%" y1="50%" x2="0" y2="50%" /></svg>
      <svg className="needle" viewBox="0 0 30 8" width={30} height={8}><path d="M0 4 22 1.5C27 1 30 2.4 30 4s-3 3-8 2.5z" /><path className="hole" d="M22 4h4" /></svg>
      {mark !== undefined && <b className="today-mark" style={{ insetInlineStart: `${mark * 100}%` }}><i>امروز</i></b>}
    </span>
  );
}

/** Spending against the days of the month, as a small spirit level. The bubble stays between the lines while both agree. */
export const Level = ({ lead }: { lead: number }) => {
  const far = Math.abs(lead);
  const shift = Math.sign(lead) * (far <= TOO_FAST ? (far / TOO_FAST) * 11 : 14 + Math.min(1, (far - TOO_FAST) / 0.3) * 68);
  return (
    <svg className="level" viewBox="0 0 220 52" width={93} height={22} aria-hidden="true">
      <rect x="2" y="2" width="216" height="48" rx="24" />
      <ellipse cx="110" cy="25" rx="19" ry="13" style={{ translate: `${-shift}px 0` }} />
      <path d="M80 3v46M140 3v46" />
    </svg>
  );
};

const byId = <T extends { id: string }>(list: readonly T[], id: string | undefined): T | undefined => list.find((x) => x.id === id);
export const nameOf = (list: readonly (Account | Category)[], id: string | undefined): string => byId(list, id)?.name ?? 'حذف‌شده';

export function describe(t: Txn, data: Data): { title: string; sub: string; icon: string } {
  const account = nameOf(data.accounts, t.accountId);
  const kind = t.kind === 'move'
    ? { name: `${account} به ${nameOf(data.accounts, t.toId)}`, icon: 'swap' }
    : t.kind === 'in'
      ? t.source === 'refund'
        ? { name: `برگشتِ پول، ${nameOf(data.categories, t.categoryId)}`, icon: 'undo' }
        : byId(SOURCES, t.source) ?? { name: 'هنوز نگفته‌ای از کجا', icon: 'clock' }
      : byId(data.categories, t.categoryId) ?? { name: 'هنوز اسم ندارد', icon: 'clock' };
  const where = t.kind === 'move' ? ['جابه‌جایی', t.fee ? `کارمزد ${toman(t.fee)}` : ''] : [t.note ? kind.name : '', account];
  return { title: t.note || kind.name, sub: [...where, fa(t.time)].filter(Boolean).join('، '), icon: kind.icon };
}

/** One line of the receipt. A fresh one is printed onto the paper. */
export function TxnRow({ txn, data, today, fresh = false }: { txn: Txn; data: Data; today?: Day; fresh?: boolean }) {
  const { title, sub, icon } = describe(txn, data);
  return (
    <button type="button" className={`row ${txn.kind}`} data-fresh={fresh || undefined} onClick={() => openSheet({ kind: 'entry', id: txn.id })}>
      <Patch icon={icon} />
      <span className="row-main"><b>{title}</b><small>{today ? `${dayLabel(txn.day, today)}، ` : ''}{sub}</small></span>
      <span className="row-end"><Money rial={txn.amount} plus={txn.kind === 'in'} /></span>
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

/** One tap answers the question. `wave` lets the pictures call for that tap once. */
export function Tiles({ items, picked, wave = false, onPick }: { items: readonly Tile[]; picked?: string | undefined; wave?: boolean; onPick: (id: string) => void }) {
  const [tapped, setTapped] = useState<string | null>(null);
  return (
    <div className="tiles" data-wave={wave || undefined} style={{ '--columns': items.length < 7 ? 3 : items.length < 13 ? 4 : 5 } as CSSProperties}>
      {items.map((t, n) => (
        <button type="button" key={t.id} className="tile" style={{ '--n': n } as CSSProperties} aria-pressed={picked === undefined ? undefined : picked === t.id} data-play={tapped === t.id || undefined}
          onClick={() => { setTapped(t.id); onPick(t.id); }} onAnimationEnd={(e) => { if (e.target === e.currentTarget) setTapped(null); }}>
          <Patch icon={t.icon} size={23} /><span>{t.name}</span>
        </button>
      ))}
    </div>
  );
}
