import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { fa } from '../core/digits.ts';
import { sortNewest, unnamed } from '../core/ledger.ts';
import { type Account, BANKS, CASH_ID, type Feed, type Txn } from '../core/model.ts';
import { type Rial, toman } from '../core/money.ts';
import { type Day, dayLabel, now, sooner } from '../core/shamsi.ts';
import { type Asked, cameFrom, entriesOf, hidesCodes, idsFor, learn, movedTo, read, type Reading, sortOut, type Spot, startOf, whenWas, wordBefore } from '../core/sms.ts';
import { hasHour } from '../core/typed.ts';
import { nextName, toldIn } from './accounts.tsx';
import type { Hue } from './hues.ts';
import { Info, Title } from './info.tsx';
import { InTurn, useStay } from './linger.tsx';
import { Jib } from './mascot.tsx';
import { Icon, Item, Kinds, MoneyInput, nameOf, Patch } from './parts.tsx';
import { takeFile } from './platform.ts';
import { newsOf, showMoved } from './record.ts';
import { Sheet } from './sheet.tsx';
import { asBefore, change, choose, type Data, dataOf, getState, newAccount, newFeed, recordSms, setPrefs, useData, useStore } from './store.ts';
import { cell, closeSheet, openSheet, say, sheet, toast } from './ui.ts';

/** The phone writes this before each message, so that they can be told apart. */
export const CUT = '###';
/** Stands in most messages about money and in hardly any with a password. */
export const USUAL_WORD = 'مانده:';
/** The words by which the phone can tell the messages of the connected accounts from all others. */
export const wordsOf = (feeds: readonly Feed[]): string[] => (feeds.length ? [...new Set(feeds.map((f) => f.word ?? USUAL_WORD))] : [USUAL_WORD]);
/** Stands in every message with a password. Those often say which shop it is for. */
export const CODE_WORD = 'رمز';
/** The step of setting up the phone in which the password itself is taken out. */
export const HIDING = 3;

/* ---- Reading what was pasted ---- */

interface Pile {
  text: string;
  /** How many of its messages have been written down, and the items that were made of them. */
  written: number;
  ids: readonly string[];
  /** The account that was just connected, when it is the first one ever. */
  joined?: string | undefined;
  /** All of it happened by then: after that the user typed in what is left. Without this, by now. */
  until?: { day: Day; time: string } | undefined;
  /** The one before this was put aside. */
  aside?: string | undefined;
  /** The message that is being asked about, and how many are left with it. */
  asked: Asked;
  left: number;
}
/** What was pasted and still has a message nobody knows. In the memory of the open app only: the text of a message is never stored. */
const pile = cell<Pile | null>(null);

const allTxns = (): Txn[] => [...getState().records.values()].filter((r) => r.type === 'txn');

/** On to the names of what has none yet. */
function askNames(first: readonly string[]): void {
  if (unnamed(dataOf(getState().records).txns).length) openSheet({ kind: 'name', first });
  else closeSheet();
}

/** Writes down every message of a known account, then asks about the others one after the other. */
export async function take(text: string, so: Pick<Pile, 'written' | 'ids' | 'joined' | 'until' | 'aside'> = { written: 0, ids: [] }): Promise<void> {
  const { records, prefs, today, phase } = getState();
  // Locked in the meantime. Nothing is known then, and every message would seem to be a strange one.
  if (phase !== 'open') return;
  const { feeds, categories, accounts } = dataOf(records);
  const txns = allTxns();
  const found = sortOut(text, { feeds, txns, skipped: new Set(prefs.smsSkipped), today });
  const { add, change: changed } = entriesOf(found.fresh, txns, so.until ?? now(), categories, accounts);
  if (add.length || changed.length) await recordSms(add, changed);
  const written = so.written + found.fresh.length;
  const ids = [...so.ids, ...add.map((t) => t.id)];

  const [next] = found.unknown;
  if (next) {
    pile.set({ text, written, ids, joined: so.joined, until: so.until, aside: so.aside, asked: next, left: found.unknown.length });
    if (sheet.get()?.kind !== 'sms') openSheet({ kind: 'sms' });
    return;
  }
  if (so.joined) return openSheet({ kind: 'joined', id: so.joined, first: ids });
  if (written) {
    askNames(ids);
    if (sheet.get()) return;
    // Nothing was asked, so a limit that is nearly reached has to be told here.
    const items = allTxns().filter((t) => ids.includes(t.id));
    const news = items.flatMap((t) => (t.kind === 'out' && t.categoryId ? [newsOf(dataOf(getState().records), t.categoryId, t.day, today, t.amount)] : []));
    const warn = news.find((n) => n.warn);
    say(warn?.text ?? (written === 1 ? news[0]?.text : undefined) ?? `${fa(written)} پیامک نوشته شد`, { icon: 'message', warn: Boolean(warn) });
    const last = items.find((t) => t.id === ids.at(-1));
    if (last) showMoved(last);
    return;
  }
  // The last one was put aside.
  if (pile.get()) return closeSheet();
  if (found.skipped.length && !found.old) return say('این پیامک را کنار گذاشته بودی', { icon: 'message', way: 'باز هم بپرس', undo: () => void askAgain(found.skipped, text) });
  say(!text.trim() ? 'چیزی کپی نشده؛ اول پیامکِ بانک را کپی کن'
    : found.old ? `پیامکِ تازه‌ای نبود؛ ${found.skipped.length ? 'هر چه لازم بود' : 'همه'} از قبل نوشته شده`
      : found.secrets ? 'این پیامکِ رمز بود؛ نگهش نداشتم' : 'در این متن پیامکِ بانکی پیدا نکردم', { icon: 'message' });
}

/** Asks after all about messages that the user had put aside. */
async function askAgain(keys: readonly string[], text: string, so?: Pick<Pile, 'written' | 'ids' | 'joined' | 'until'>): Promise<void> {
  try {
    await setPrefs({ smsSkipped: getState().prefs.smsSkipped.filter((k) => !keys.includes(k)) });
    await take(text, so && { written: so.written, ids: so.ids, joined: so.joined, until: so.until });
  } catch { /* the store has already said so */ }
}

/** What the file of the phone tells about how the phone was set up. */
async function seePhone(text: string): Promise<void> {
  const { records, prefs } = getState();
  const hidden = hidesCodes(text);
  const works = [...wordsOf(dataOf(records).feeds).filter((w) => text.includes(w)), ...(hidden ? [CODE_WORD] : [])].filter((w) => !prefs.guideDone.includes(w));
  if (hidden === false) await setPrefs({ codesShown: true, guideAt: HIDING, guideDone: [...prefs.guideDone, ...works].filter((w) => w !== CODE_WORD) });
  else if (works.length || (hidden && prefs.codesShown)) await setPrefs({ codesShown: false, guideAt: 0, guideDone: [...prefs.guideDone, ...works] });
}

let tries = 0;
/** Has to be called straight from a tap: only then does a phone hand over what was copied. */
export async function takeCopied(): Promise<void> {
  const mine = ++tries;
  let text: string;
  try {
    text = await navigator.clipboard.readText();
  } catch {
    // Tapped twice: the phone turns down the first, and still asks for the second.
    if (mine !== tries) return;
    if (sheet.get()?.kind !== 'sms') openSheet({ kind: 'sms' });
    return say('گوشی اجازه نداد؛ انگشتت را روی کادر نگه دار و خودت بچسبان', { warn: true });
  }
  // Only the phone itself cuts messages apart. So it is set up, tested or not.
  // When something cannot be stored, the store has already said so. That is no reason not to read the messages.
  if (text.includes(CUT) && getState().phase === 'open') await seePhone(text).catch(() => {});
  await take(text).catch(() => {});
}

export async function takeFromFile(): Promise<void> {
  const text = await takeFile('.txt,text/plain');
  if (text !== null) await take(text).catch(() => {});
}

/* ---- One message ---- */

type Role = 'amount' | 'balance' | 'mark';
const ROLES: readonly { id: Role; name: string; hue: Hue }[] = [
  { id: 'amount', name: 'مبلغ', hue: 'orange' },
  { id: 'balance', name: 'مانده', hue: 'green' },
  { id: 'mark', name: 'حساب', hue: 'denim' },
];
type At = Reading['at'];

/** A message as the phone shows it, with every number in the colour of what it is. */
function Bubble({ text, spots, at, chosen, onSpot }: { text: string; spots: readonly Spot[]; at: At; chosen?: number | null; onSpot?: (spot: number) => void }) {
  let from = 0;
  const parts: ReactNode[] = [];
  spots.forEach((s, i) => {
    const role = ROLES.find((r) => at[r.id] === i);
    parts.push(text.slice(from, s.from));
    from = s.to;
    // A new key for a new colour: it is seen to land on the number.
    parts.push(onSpot ? (
      <button type="button" key={`${i}${role?.id}`} className="spot" data-hue={role?.hue} data-role={role?.id} aria-pressed={chosen === i} aria-label={`${s.text}${role ? `، ${role.name}` : ''}`} onClick={() => onSpot(i)}>
        <bdi dir="ltr">{s.text}</bdi>
      </button>
    ) : <span key={i} className="spot" data-hue={role?.hue} data-role={role?.id}><bdi dir="ltr">{s.text}</bdi></span>);
  });
  parts.push(text.slice(from));
  return <div className="bubble">{parts}</div>;
}

const endOf = (mark: string): string => {
  const digits = mark.replace(/\D/g, '');
  return digits.length > 4 ? `…${digits.slice(-4)}` : mark;
};

const core = (name: string): string => name.replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/بانک|[\d۰-۹]/g, '').replace(/[\s\u200c]+/g, ' ').trim();

/** The account a message is most likely about. */
function likely({ brand, mark }: Reading, data: Data, own: readonly Account[]): string | null {
  const digits = (m: string): string => m.replace(/\D/g, '');
  const known = mark && data.feeds.find((f) => f.mark && digits(f.mark).length > 3 && (digits(mark).endsWith(digits(f.mark)) || digits(f.mark).endsWith(digits(mark))));
  if (known) return known.accountId;
  const named = brand ? own.filter((a) => core(a.name) && core(brand).includes(core(a.name))) : [];
  return named.length === 1 ? named[0]!.id : !brand && own.length === 1 ? own[0]!.id : null;
}

const NEW = 'new';
/** What a tap has just opened must not lie below the edge. */
const intoSight = (it: HTMLElement | null): void => it?.scrollIntoView({ block: 'nearest' });

function Ask({ asked: { key: id, text, reading, shop }, left, aside, work }: { asked: Asked; left: number; aside?: string | undefined; work: (job: () => Promise<void>) => void }) {
  const data = useData();
  const today = useStore((s) => s.today);
  const own = data.accounts.filter((a) => a.active && a.id !== CASH_ID);
  const [at, setAt] = useState(reading.at);
  const [way, setWay] = useState(reading.way);
  const [inToman, setInToman] = useState(false);
  const [role, setRole] = useState<Role | null>(null);
  const [spot, setSpot] = useState<number | null>(null);
  const [accountId, setAccountId] = useState(() => likely(reading, data, own));
  const [name, setName] = useState(() => {
    const bank = BANKS.find((b) => reading.brand && core(reading.brand).includes(b));
    return bank ? nextName(bank, data.accounts.map((a) => a.name)) : '';
  });
  const [inIt, setInIt] = useState<Rial | null>(null);
  /** How many times connecting was tried with something missing. */
  const [missed, setMissed] = useState(0);

  // What is shown is read again with what the user has said, the same way the next messages will be read.
  const facts = at.amount === null ? null : { amount: at.amount, balance: at.balance, mark: at.mark, way: way ?? 'out' as const, toman: inToman };
  const shape = facts && learn(text, facts);
  const shown = shape ? read(text, today, shape) : reading;
  const unitless = facts !== null && learn(text, { ...facts, toman: true }).toman === true;
  const worth = (r: 'amount' | 'balance'): Rial | null => (at[r] === null ? null : shown.spots[at[r]]?.rial ?? null);
  const amount = worth('amount');
  const balance = worth('balance');
  const isNew = accountId === NEW;

  const put = (r: Role, i: number | null): void => {
    if (r !== 'mark' && i !== null && !shown.spots[i]!.rial && (r === 'amount' || shown.spots[i]!.rial === null)) return say('این عدد مبلغِ پول نیست', { warn: true });
    setAt((was) => {
      const next = { ...was, [r]: i };
      // A number is one thing only. When amount and balance were taken for each other, both are right with one tap.
      for (const other of ['amount', 'balance', 'mark'] as const) {
        if (other !== r && i !== null && was[other] === i) next[other] = other === 'mark' || r === 'mark' ? null : was[r];
      }
      return next;
    });
    setRole(null);
    setSpot(null);
  };
  const tapFact = (r: Role): void => (spot !== null ? put(r, spot) : setRole(role === r ? null : r));
  const tapSpot = (i: number): void => (role ? put(role, i) : setSpot(spot === i ? null : i));

  const connect = (): void => {
    if (!shape || amount === null || !way || !accountId || (isNew && !name.trim())) return setMissed(missed + 1);
    work(async () => {
      const when = pile.get()?.until ?? now();
      const { brand, mark, frame } = shown;
      const like = { frame, shape, ...(brand ? { brand } : {}), ...(mark ? { mark } : {}) };
      // One that does not say its day came before those that stand behind it.
      const behind = shown.day ? undefined
        : whenWas(id, sortOut(pile.get()?.text ?? text, { feeds: [...data.feeds, newFeed({ accountId, ...like })], txns: allTxns(), skipped: new Set(getState().prefs.smsSkipped), today }).fresh, when);
      // This one is written the way it was shown, whatever would be read out of it.
      const said: Reading = { ...shown, way, amount, balance, ...behind };
      const start = startOf(said, when);
      const fresh = isNew ? newAccount(name.trim(), start?.opening ?? inIt ?? 0, start?.openedAt) : null;
      const ids = idsFor(shown);
      const isFree = (one: string): boolean => !getState().records.has(one);
      if (fresh && ids && isFree(ids.account)) fresh.id = ids.account;
      const word = at.balance === null ? null : wordBefore(text, shown.spots[at.balance]!);
      const account = fresh?.id ?? accountId;
      // The same kind of message once more: what was learned before stays.
      const old = data.feeds.find((f) => f.accountId === account && f.frame === frame && f.mark === (mark ?? undefined));
      const ways = [...shape.ways, ...(old?.shape?.ways ?? []).filter((w) => w.words !== shape.ways[0]?.words)];
      const feed = newFeed({ accountId: account, ...like, shape: { ...shape, ways }, ...(word ? { word } : {}) }, old);
      if (!old && ids && isFree(ids.feed)) feed.id = ids.feed;
      const { add, change: changed } = entriesOf([{ key: id, text, reading: said, feed, ...(shop ? { shop } : {}) }], allTxns(), when, data.categories, data.accounts);
      /** What is in the new account was typed in just now, and knows of every message there is. */
      const typed = fresh !== null && !start;
      await recordSms(typed ? add.map((t) => ({ ...t, early: true as const })) : add, changed, fresh ? [fresh, feed] : [feed]);
      // Closed in the meantime: this one is saved, and the others can be pasted again.
      const rest = pile.get();
      if (rest) await take(rest.text, {
        written: rest.written + 1, ids: [...rest.ids, ...add.map((t) => t.id)], joined: rest.joined ?? (data.feeds.length ? undefined : account), until: rest.until ?? (typed ? sooner(when, '') : undefined),
      });
    });
  };
  const skip = (): void => work(async () => {
    const [rest, before] = [pile.get(), toast.get()];
    await setPrefs({ smsSkipped: [...getState().prefs.smsSkipped, id] });
    if (rest) await take(rest.text, { ...rest, aside: id });
    // With another one to ask about, the way back stands above that: a notice would lie over the question.
    const news = toast.get();
    if (!pile.get() && !(news?.warn && news !== before)) say('این پیامک را کنار گذاشتم', { icon: 'message', undo: () => void askAgain([id], rest?.text ?? text, { written: 0, ids: [], until: rest?.until }) });
  });

  const lacks = missed > 0 && (amount === null ? 'مبلغ را در پیامک نشانم بده.' : !way ? 'بگو پول رفت یا آمد.' : !accountId ? 'بگو مالِ کدام حساب است.' : isNew && !name.trim() ? 'اسمِ حسابِ تازه را بنویس.' : null);
  return (
    <Sheet tall title="این پیامک را یادم بده" about="lesson" onClose={closeSheet} foot={
      <>
        <button type="button" className="plain" onClick={skip}>لازم نیست</button>
        <button type="button" className="main" onClick={connect}>وصلش کن</button>
      </>
    }>
      <div className="lesson" key={id}>
        {aside ? <p className="ask-sub">قبلی را کنار گذاشتم. <button type="button" className="link" onClick={() => work(() => askAgain([aside], pile.get()?.text ?? text, pile.get() ?? undefined))}>برگردان</button></p>
          : left > 1 && <p className="ask-sub">{fa(left)} پیامکِ ناآشنا هست؛ یکی‌یکی می‌پرسم.</p>}
        <Bubble text={text} spots={shown.spots} at={at} chosen={spot} onSpot={tapSpot} />
        <div className="facts">
          {ROLES.map((r) => {
            const value = r.id === 'mark' ? (at.mark === null ? null : <bdi dir="ltr">{fa(endOf(shown.spots[at.mark]!.text))}</bdi>) : worth(r.id) === null ? null : <bdi dir="ltr">{toman(worth(r.id)!)}</bdi>;
            return (
              <button type="button" key={r.id} className="fact" data-hue={r.hue} data-asked={spot !== null || undefined} aria-pressed={role === r.id} onClick={() => tapFact(r.id)}>
                <small>{r.name}</small><b key={String(at[r.id])}>{value ?? (r.id === 'amount' ? 'کدام؟' : 'ندارد')}</b>{r.id !== 'mark' && value && <small>تومان</small>}
              </button>
            );
          })}
        </div>
        <p className="hint" aria-live="polite">
          {role ? <>حالا {role === 'mark' ? 'شماره‌ی حساب' : ROLES.find((r) => r.id === role)!.name} را در پیامک بزن.{role !== 'amount' && at[role] !== null && <> <button type="button" className="link" onClick={() => put(role, null)}>ندارد</button></>}</>
            : spot !== null ? 'این عدد کدام است؟ یکی از سه خانه را بزن.' : 'اگر رنگِ عددی اشتباه است، همان عدد را بزن و بگو چیست.'}
        </p>
        {unitless && <p className="unit"><span>عددهای این پیامک</span><Kinds label="واحدِ پیامک" value={inToman ? 'toman' : 'rial'} onPick={(u) => setInToman(u === 'toman')} of={[['rial', 'ریال است'], ['toman', 'تومان است']]} /></p>}
      </div>

      <Kinds label="پول رفت یا آمد؟" value={way} onPick={setWay} of={[['out', 'پول رفت'], ['in', 'پول آمد']]} />
      <div className="whose">
        <h3>مالِ کدام حساب است؟</h3>
        <div className="banks">
          {own.map((a) => <button type="button" key={a.id} aria-pressed={a.id === accountId} onClick={() => setAccountId(a.id)}>{a.name}</button>)}
          <button type="button" aria-pressed={isNew} onClick={() => setAccountId(NEW)}><Icon name="plus" size={16} />حسابِ تازه</button>
        </div>
      </div>
      {isNew && (
        <div className="made" ref={intoSight}>
          <label className="field"><span>اسمِ حساب</span><input value={name} maxLength={30} autoFocus={!name} onChange={(e) => setName(e.target.value)} /></label>
          {balance === null ? <MoneyInput label="الان چقدر در آن است؟" value={inIt} onChange={setInIt} /> : <p className="hint">موجودی‌اش را از همین پیامک برمی‌دارم.</p>}
        </div>
      )}
      {lacks && <p key={missed} className="hint warn nope" role="alert">{lacks}</p>}
    </Sheet>
  );
}

/** Made up, to show what happens with a message. */
const EXAMPLE = 'برداشت: 2,500,000\nحساب: 40010077\nمانده: 34,000,000\n1405/10/08-12:30';

function Paste() {
  const today = useStore((s) => s.today);
  const [text, setText] = useState('');
  const example = useMemo(() => read(EXAMPLE, today), [today]);
  return (
    <Sheet tall title="پیامکِ بانک" about="sms" onClose={closeSheet} foot={<button type="button" className="main" onClick={() => void (text.trim() ? take(text).catch(() => {}) : takeCopied())}><Icon name="message" size={20} />{text.trim() ? 'همین را بخوان' : 'بچسبان'}</button>}>
      <div className="example" aria-hidden="true"><Bubble text={EXAMPLE} spots={example.spots} at={example.at} /></div>
      <ol className="how">
        <li>یک پیامکِ همان بانک را در برنامه‌ی پیام‌ها نگه دار و کپی کن.</li>
        <li>برگرد این‌جا و «بچسبان» را بزن.</li>
        <li>بگو مالِ کدام حساب است. از آن به بعد خودم پیامک‌هایش را می‌شناسم.</li>
      </ol>
      <textarea aria-label="متنِ پیامک" rows={3} placeholder="یا نوشته‌ی پیامک را همین‌جا بگذار" value={text} onChange={(e) => setText(e.target.value)} />
      <button type="button" className="link" onClick={() => void takeFromFile()}>از فایلِ پیامک‌ها بخوان</button>
    </Sheet>
  );
}

export function SmsSheet() {
  const { leaving } = useStay();
  const asked = pile.use();
  const [now, setNow] = useState(asked);
  // What was asked stays on the sheet while it leaves, but is over by then: the next one may be there already.
  if (!leaving && now !== asked) setNow(asked);
  const busy = useRef(false);
  useEffect(() => (leaving ? undefined : () => pile.set(null)), [leaving]);
  const work = (job: () => Promise<void>): void => {
    if (busy.current) return;
    busy.current = true;
    // When it cannot be stored, the store has already said so, and what was chosen is still there.
    void job().catch(() => {}).then(() => void (busy.current = false));
  };
  return <InTurn of={now?.asked.key ?? ''}>{now ? <Ask key={now.asked.key} asked={now.asked} left={now.left} aside={now.aside} work={work} /> : <Paste />}</InTurn>;
}

/** After the first account was connected. */
export function JoinedSheet({ id, first }: { id: string; first: readonly string[] }) {
  const data = useData();
  return (
    <Sheet title="وصل شد" onClose={() => askNames(first)} foot={
      <>
        <button type="button" className="plain" onClick={() => askNames(first)}>بعداً</button>
        <button type="button" className="main" onClick={() => openSheet({ kind: 'guide' })}>راهش بینداز</button>
      </>
    }>
      <div className="finish"><Jib mood="joy" /></div>
      <p className="ask">از این به بعد پیامک‌های {nameOf(data.accounts, id)} را می‌شناسم.</p>
      <p className="ask-sub">می‌خواهی خودِ گوشی جمعشان کند تا دیگر چیزی کپی نکنی؟ یک بار راهش می‌اندازی و تمام.</p>
    </Sheet>
  );
}

/* ---- What is connected ---- */

const itemsOf = (data: Data, accountId: string): Txn[] => cameFrom(accountId, data.txns).filter((t) => t.sms?.length);

export function FeedSheet({ id }: { id: string }) {
  const data = useData();
  const today = useStore((s) => s.today);
  // What the sheet was opened for stays on it while it leaves.
  const [{ name, feeds, items }] = useState(() => ({ name: nameOf(data.accounts, id), feeds: data.feeds.filter((f) => f.accountId === id), items: itemsOf(data, id) }));
  const last = sortNewest(items)[0];
  const marks = [...new Set(feeds.map((f) => f.mark && endOf(f.mark)).filter((m) => m !== undefined))];
  const others = data.accounts.filter((a) => a.active && a.id !== id && a.id !== CASH_ID);
  type Both = Feed | Txn;
  const move = (to: Account): void => {
    const all: [Both, Partial<Both>][] = [...feeds.map((f): [Both, Partial<Both>] => [f, { accountId: to.id }]), ...movedTo(id, to.id, allTxns())];
    closeSheet();
    void change<Both>(...all).then(() => say(`پیامک‌ها رفت به حسابِ ${to.name}`, { icon: 'message', undo: () => void change<Both>(...asBefore(all)).catch(() => {}) }), () => {});
  };
  const cut = (): void => {
    closeSheet();
    void change<Feed>(...feeds.map((f): [Feed, Partial<Feed>] => [f, { deleted: true }])).then(() =>
      say(`پیامکِ ${name} جدا شد`, { icon: 'message', undo: () => void change<Feed>(...feeds.map((f): [Feed, Partial<Feed>] => [f, { deleted: undefined }])).catch(() => {}) }), () => {});
  };
  return (
    <Sheet title={`پیامکِ ${name}`} about="feed" onClose={closeSheet} foot={<button type="button" className="plain danger" onClick={cut}>جدا کن</button>}>
      <dl className="told">
        {marks.length > 0 && <div><dt>شماره‌ی حساب در پیامک</dt><dd><bdi dir="ltr">{fa(marks.join('  '))}</bdi></dd></div>}
        <div><dt>نوشته‌شده از پیامک</dt><dd>{fa(items.length)} مورد</dd></div>
        {last && <div><dt>آخرین پیامک</dt><dd>{dayLabel(last.day, today)}{hasHour(last) && `، ${fa(last.time)}`}</dd></div>}
      </dl>
      {others.length > 0 && (
        <div className="whose">
          <h3>مالِ حسابِ دیگری است؟</h3>
          <div className="banks">{others.map((a) => <button type="button" key={a.id} onClick={() => move(a)}>{a.name}</button>)}</div>
        </div>
      )}
      <p className="hint">اگر جدایش کنی، آنچه تا حالا نوشته شده می‌ماند.</p>
    </Sheet>
  );
}

/** Part of the settings. */
export function SmsGroup() {
  const data = useData();
  const guideDone = useStore((s) => s.prefs.guideDone);
  const joined = data.accounts.filter((a) => data.feeds.some((f) => f.accountId === a.id));
  const words = wordsOf(data.feeds);
  const open = words.find((w) => !guideDone.includes(w));
  const shops = guideDone.includes(CODE_WORD);
  return (
    <section className="paper group">
      <header><Title of="sms">پیامکِ بانک</Title></header>
      {joined.map((a) => (
        <Item key={a.id} icon="message" title={a.name} note={`${fa(itemsOf(data, a.id).length)} مورد از پیامک نوشته شده`}>
          <button type="button" className="plain" onClick={() => openSheet({ kind: 'feed', id: a.id })}>تغییر</button>
        </Item>
      ))}
      <Item icon="plus" title={joined.length ? 'یک شماره‌ی دیگر' : 'وصل کردنِ پیامکِ بانک'} note="یک پیامکش را بچسبان و بگو مالِ کدام حساب است.">
        <button type="button" className="plain" onClick={() => openSheet({ kind: 'sms' })}>وصل کن</button>
      </Item>
      {joined.length > 0 && (
        <>
          <Item icon="phone" title="جمع شدنِ خودکار در آیفون" note={open ? 'یک بار راهش می‌اندازی و دیگر چیزی کپی نمی‌کنی.' : 'راه افتاده'}>
            <button type="button" className="plain" onClick={() => openSheet({ kind: 'guide', word: open ?? words[0]! })}>{open ? 'راه بینداز' : 'ببین'}</button>
          </Item>
          {!open && (
            <Item icon="tag" title="اسمِ فروشگاه از پیامکِ رمز" note={shops ? 'این هم راه افتاده' : 'خودِ رمز هیچ‌جا نوشته نمی‌شود.'}>
              <button type="button" className="plain" onClick={() => openSheet({ kind: 'guide', word: CODE_WORD })}>{shops ? 'ببین' : 'راه بینداز'}</button>
            </Item>
          )}
          <Item icon="file" title="خواندن از فایلِ پیامک‌ها" note="همان فایلی که آیفون پیامک‌ها را در آن جمع می‌کند.">
            <button type="button" className="plain" onClick={() => void takeFromFile()}>بخوان</button>
          </Item>
        </>
      )}
    </section>
  );
}

/** Says that the phone is not set up yet. Whoever does not want that after all is not told for ever. */
const Unfinished = ({ icon, way, word, children }: { icon: string; way: string; word?: string; children: ReactNode }) => (
  <div className="with-x">
    <button type="button" className="notice" onClick={() => openSheet(word ? { kind: 'guide', word } : { kind: 'guide' })}><Patch icon={icon} /><span>{children}</span><b>{way}</b></button>
    <button type="button" className="round" aria-label="بی‌خیالِ راه انداختنِ گوشی" onClick={() => choose({ guideAt: 0, codesShown: false })}><Icon name="x" size={20} /></button>
  </div>
);

/** Part of the first page: an offer as long as nothing is connected, then the one button that is needed. */
export function SmsBox() {
  const data = useData();
  const { smsLater, guideAt, codesShown } = useStore((s) => s.prefs);
  if (data.feeds.length) {
    return (
      <>
        <div className="with-info"><button type="button" className="read-sms" onClick={() => void takeCopied()}><Patch icon="message" size={20} /><span>پیامک‌های تازه را بخوان</span></button><Info of="readSms" /></div>
        {codesShown
          ? <Unfinished icon="lock" way="درستش کن" word={CODE_WORD}>گوشی خودِ رمزها را هم در فایل می‌نویسد</Unfinished>
          : guideAt > 0 && <Unfinished icon="phone" way="ادامه بده">راه انداختنِ گوشی نیمه‌کاره است</Unfinished>}
      </>
    );
  }
  if (smsLater) return null;
  return (
    <div className="offer paper">
      <Patch icon="message" />
      <div><b>ثبتِ خودکارِ خرج‌ها</b><div className="titled"><small>با پیامکِ بانک</small><Info of="sms" /></div></div>
      <button type="button" className="plain" onClick={() => openSheet({ kind: 'sms' })}>وصل کن</button>
      <button type="button" className="round" aria-label="فعلاً نه" onClick={() => choose({ smsLater: true })}><Icon name="x" size={20} /></button>
    </div>
  );
}

/** Told when an account and its bank do not agree on what is left. */
export function Gaps() {
  const data = useData();
  const apart = useMemo(() => data.accounts.filter((a) => {
    const told = a.active && data.feeds.some((f) => f.accountId === a.id) && toldIn(a, data);
    return told && told.bank !== told.book;
  }), [data]);
  return apart.map((a) => (
    <button type="button" key={a.id} className="notice" onClick={() => openSheet({ kind: 'account', id: a.id, told: true })}>
      <Patch icon="bank" /><span>موجودیِ {a.name} با پیامکِ بانک نمی‌خواند</span><b>درستش کن</b>
    </button>
  ));
}
