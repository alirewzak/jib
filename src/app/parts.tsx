import { type ComponentProps, createContext, type CSSProperties, type PointerEvent, type ReactNode, type Ref, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { fa } from '../core/digits.ts';
import { TOO_FAST } from '../core/ledger.ts';
import { type Account, type Category, type Group, ME, SOURCES, type Txn } from '../core/model.ts';
import { retype, type Rial, short, toman, words } from '../core/money.ts';
import { addDays, addMonths, type Day, dayLabel, type Month, monthLabel, monthLen, weekday } from '../core/shamsi.ts';
import { hueOf } from './hues.ts';
import { makeRoom } from './keyboard.ts';
import { comeIn, goAway } from './motion.ts';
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

/** A picture on a drop of coloured glass. The colour belongs to the picture, so it is the same everywhere. */
export const Patch = ({ icon, size = 21 }: { icon: string; size?: number }) => <span className="patch" data-hue={hueOf(icon)}><Icon name={icon} size={size} /></span>;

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

interface Stay {
  leaving: boolean;
  /** It took the place of another one that was still there, so it does not come from anywhere. */
  instead: boolean;
  /** To be called when nothing of it is seen any more. */
  gone: () => void;
}
const Staying = createContext<Stay>({ leaving: false, instead: false, gone: () => {} });
export const useStay = (): Stay => useContext(Staying);
/** Longer than anything takes to leave. */
const LONGEST = 700;

/** Keeps something on the screen after it was closed, until it has been seen leaving. */
export function Linger<T>({ of, children }: { of: T | null; children: (value: T) => ReactNode }) {
  // Each opening is a turn of its own: opened again while still leaving, it starts afresh.
  const [{ last, shown, turn, instead }, set] = useState({ last: of, shown: of, turn: 0, instead: false });
  if (last !== of) set({ last: of, shown: of ?? shown, turn: of === null ? turn : turn + 1, instead: of === null ? instead : last !== null });
  const leaving = of === null && shown !== null;
  const gone = useCallback(() => set((s) => (s.last === null ? { ...s, shown: null } : s)), []);
  useEffect(() => {
    if (!leaving) return;
    const timer = setTimeout(gone, LONGEST);
    return () => clearTimeout(timer);
  }, [leaving, gone]);
  const stay = useMemo(() => ({ leaving, instead, gone }), [leaving, instead, gone]);
  const value = of ?? shown;
  return value === null ? null : <Staying key={turn} value={stay}>{children(value)}</Staying>;
}

const PULLED_FAR = 110;
const PULLED_FAST = 0.6;
const inTheMiddle = matchMedia('(min-width: 900px)');
const atRest = (): string => (inTheMiddle.matches ? 'translateY(0px) scale(1)' : 'translateY(0px)');
/** Where a sheet comes from and goes to, in pixels, so that it can turn back at any moment. */
const outside = (dialog: HTMLElement): string => (inTheMiddle.matches ? 'translateY(22px) scale(.96)' : `translateY(${dialog.offsetHeight + 24}px)`);
const fade = (from: number, to: number): { opacity?: number[] } => (inTheMiddle.matches ? { opacity: [from, to] } : {});

/** How many sheets are open. Below them the page rests, and the moment one starts to leave it can be used again. */
let open = 0;
const pageRests = (by: 1 | -1): void => {
  open += by;
  document.getElementById('root')!.inert = open > 0;
};

/**
 * A field marked `data-first` is what the sheet was opened for: it gets the focus. `tall` is for sheets that are typed in:
 * they reach up to the clock and never move, whether a keyboard lies over their lower half or not.
 */
export function Sheet({ title, head, onClose, children, foot, tall = false }: {
  title: string; head?: ReactNode; onClose: () => void; children: ReactNode; foot?: ReactNode; tall?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const shade = useRef<HTMLDivElement>(null);
  const id = useId();
  const { leaving, instead, gone } = useStay();

  useLayoutEffect(() => {
    if (leaving) return;
    const before = document.activeElement as HTMLElement | null;
    const dialog = ref.current!;
    pageRests(1);
    // At once, while the tap that opened it still counts: only then does a phone bring up its keyboard. And before it moves:
    // a phone looks where the field is at this moment, and moves the whole page when that is not in sight.
    (dialog.querySelector<HTMLElement>('[data-first]') ?? dialog.querySelector('h2')!).focus({ preventScroll: true });
    return () => {
      pageRests(-1);
      if (before?.isConnected) before.focus({ preventScroll: true });
    };
  }, [leaving]);

  useLayoutEffect(() => {
    const dialog = ref.current!;
    if (instead) return void comeIn(dialog, { opacity: [0.5, 1] }, 200);
    comeIn(shade.current!, { opacity: [0, 1] }, 320);
    // While it is on its way, the caret would stand where the field is going to be.
    dialog.dataset.coming = '';
    comeIn(dialog, { transform: [outside(dialog), atRest()], ...fade(0, 1) }, inTheMiddle.matches ? 260 : 440).finished
      .then(() => delete dialog.dataset.coming, () => {});
  }, []);

  useLayoutEffect(() => {
    if (!leaving) return;
    const dialog = ref.current!;
    const { m42: at } = new DOMMatrixReadOnly(getComputedStyle(dialog).transform);
    goAway(shade.current!, { opacity: [1, 0] }, 240);
    goAway(dialog, { transform: [inTheMiddle.matches ? atRest() : `translateY(${at}px)`, outside(dialog)], ...fade(1, 0) }, inTheMiddle.matches ? 160 : 250).finished.then(gone, () => {});
  }, [leaving, gone]);

  useEffect(() => {
    if (leaving) return;
    const close = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      onClose();
    };
    addEventListener('keydown', close);
    return () => removeEventListener('keydown', close);
  });

  /** Pulling the top edge down closes it, as people are used to on a phone. */
  const pull = (e: PointerEvent<HTMLElement>): void => {
    if (e.pointerType === 'mouse' || leaving || (e.target as HTMLElement).closest('button')) return;
    const dialog = ref.current!;
    const { currentTarget: edge, clientY: from, timeStamp: begun } = e;
    edge.setPointerCapture(e.pointerId);
    let far = 0;
    const move = (m: globalThis.PointerEvent): void => {
      far = Math.max(0, m.clientY - from);
      dialog.style.transform = `translateY(${far}px)`;
    };
    const end = (u: globalThis.PointerEvent): void => {
      edge.removeEventListener('pointermove', move);
      edge.removeEventListener('pointerup', end);
      edge.removeEventListener('pointercancel', end);
      if (u.type === 'pointerup' && (far > PULLED_FAR || (far > 30 && far / (u.timeStamp - begun) > PULLED_FAST))) return onClose();
      dialog.style.transform = '';
      if (far) comeIn(dialog, { transform: [`translateY(${far}px)`, atRest()] }, 320);
    };
    edge.addEventListener('pointermove', move);
    edge.addEventListener('pointerup', end);
    edge.addEventListener('pointercancel', end);
  };
  return createPortal(
    <>
      <div ref={shade} className="shade" data-leaving={leaving || undefined} onClick={onClose} />
      <dialog ref={ref} open className={tall ? 'sheet tall' : 'sheet'} aria-modal="true" aria-labelledby={id} data-leaving={leaving || undefined}
        onMouseDown={(e) => makeRoom(e.target)} onClick={(e) => makeRoom((e.target as Element).closest('label')?.control)} onFocus={(e) => makeRoom(e.target)}>
        <header className="sheet-head" onPointerDown={pull}>
          <h2 id={id} tabIndex={-1} className={head ? 'away' : ''}>{title}</h2>
          {head}
          <button type="button" className="round" aria-label="بستن" onClick={onClose}><Icon name="x" /></button>
        </header>
        <div className="sheet-body"><div className="sheet-in">{children}</div></div>
        {foot && <footer className="sheet-foot">{foot}</footer>}
      </dialog>
    </>, document.body);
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

/** Nothing costs less than this, so thousands were meant. In rial. */
const FEW = 100_000;

/** The amount, and below it the same in words, so that an extra or missing zero is seen. `known` is an amount that is not asked about, because it was saved before. */
export function AmountZone({ known, missed, value, onChange, children, ...rest }: ComponentProps<typeof Amount> & { known?: Rial | undefined; missed: number; children?: ReactNode }) {
  const [sure, setSure] = useState(known);
  const few = value > 0 && value < FEW && value !== sure;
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
  <button type="button" className="chip" aria-label={`${label}: ${text}`} aria-expanded={open} onClick={onTap}><Icon name={icon} size={17} /><span>{text}</span></button>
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

function describeShared(t: Txn, data: Data): { title: string; sub: string; icon: string } {
  const { group: id, paid, parts, back } = t.shared!;
  const group = byId(data.groups, id);
  const name = group?.name ?? 'دُنگی';
  const [from, ...more] = Object.keys(paid);
  const own = t.amount > 0 ? `${toman(t.amount)} دادی` : more.length ? 'بقیه دادند' : `${calledOf(group, from)} داد`;
  return back
    ? { title: t.kind === 'in' ? `${calledOf(group, from)} پس داد` : `به ${calledOf(group, Object.keys(parts)[0])} دادی`, sub: `${name}، ${nameOf(data.accounts, t.accountId)}، ${fa(t.time)}`, icon: 'swap' }
    : { title: t.note || name, sub: [t.note ? name : '', own, fa(t.time)].filter(Boolean).join('، '), icon: group?.icon ?? 'pizza' };
}

/** What an item is worth to the user: of something that is shared only the own part, whoever paid. */
export const worthOf = (t: Txn): Rial => (t.shared && !t.shared.back ? t.shared.parts[ME] ?? 0 : t.amount);

export function describe(t: Txn, data: Data): { title: string; sub: string; icon: string } {
  if (t.shared) return describeShared(t, data);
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
          <Patch icon={t.icon} size={23} /><span>{t.name}</span>
        </button>
      ))}
    </div>
  );
}
