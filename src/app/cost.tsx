import { type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import type { Fields } from '../core/change.ts';
import { fa } from '../core/digits.ts';
import { unnamed } from '../core/ledger.ts';
import { type Group, ME, MISC_ID, type Person, type Shared, type Txn } from '../core/model.ts';
import { type Rial, short, toman } from '../core/money.ts';
import { dayLabel, type Moment, now } from '../core/shamsi.ts';
import { namesIn, payments, personFor, splitCost, standings, usualGroup, usualPayer } from '../core/split.ts';
import { hasHour, hourFor, typedLater } from '../core/typed.ts';
import { Info } from './info.tsx';
import { AmountZone, calledOf, Chip, Icon, Kinds, nameOf, Patch, type Tile, Tiles, usableTiles } from './parts.tsx';
import { type Amounts, Head, OwnAmounts, People } from './people.tsx';
import { AccountPick, DayPick, StaysSame, useKnown } from './picks.tsx';
import { changeTxn, newsOf, removeTxn, sayRecorded } from './record.ts';
import { CATEGORY_ICONS, ICON_NAMES, type IconName } from './shapes.ts';
import { Sheet, useChanged } from './sheet.tsx';
import { addGroup, addTxn, change, type Data, dataOf, getState, useData, useStore } from './store.ts';
import { closeSheet, type CostDraft, type CostStart, forgetKept, go, openSheet, say, type SheetState, useSave } from './ui.ts';

/** Stands beside the categories: something that several people share. */
export const SPLIT: Tile = { id: 'split', name: 'دُنگی', icon: 'pizza' };

/** The sheet for a shared cost. As long as there is nobody to share it with, they are asked for first. */
export const splitUp = (data: Data, cost: CostStart): SheetState => (data.groups.some((g) => !g.done) ? { kind: 'cost', ...cost } : { kind: 'group', cost });

/** Whether something was typed on the way here that is not saved yet. */
const saysMore = (draft: CostDraft | undefined, old: Txn | undefined): boolean => Boolean(draft && (old
  ? draft.amount !== old.amount || draft.accountId !== old.accountId || draft.day !== old.day || (draft.timed && draft.time !== old.time)
    || draft.note !== (old.note ?? '') || Boolean(draft.back) !== (old.kind === 'in')
  : draft.amount || draft.note));

const sum = (amounts: Amounts, of: readonly string[] = Object.keys(amounts)): Rial => of.reduce((all, id) => all + (amounts[id] ?? 0), 0);
const noZeros = (amounts: Amounts): Record<string, Rial> => Object.fromEntries(Object.entries(amounts).filter(([, amount]) => amount));
export const itemsOf = (data: Data, group: Group): Txn[] => data.shared.filter((t) => t.shared!.group === group.id);
export const movesOf = (group: Group, items: readonly Txn[]) => payments(new Map(standings(group, items).map((s) => [s.person.id, s.balance])));

/** Who paid, and for whom it was. */
interface Who {
  several: boolean;
  payers: readonly string[];
  paid: Amounts;
  /** Not the same for everyone. */
  own: boolean;
  among: readonly string[];
  parts: Amounts;
}

function whoOf(group: Group, shared: Shared | undefined, payer: string): Who {
  const all = group.people.map((p) => p.id);
  if (!shared || shared.back) return { several: false, payers: [payer], paid: {}, own: false, among: all, parts: {} };
  const inOrder = (amounts: Amounts): string[] => [...all.filter((id) => amounts[id]), ...Object.keys(amounts).filter((id) => !all.includes(id))];
  const [payers, among] = [inOrder(shared.paid), inOrder(shared.parts)];
  const same = splitCost(sum(shared.parts), among)!;
  const own = among.some((id) => same[id] !== shared.parts[id]);
  return { several: payers.length > 1, payers, paid: payers.length > 1 ? shared.paid : {}, own, among, parts: own ? shared.parts : {} };
}

interface Pay { from: string; to: string }
/** Who probably gives whom money: as it is needed to become even, and the user first. */
function payOf(group: Group, items: readonly Txn[], said: Partial<Pay>): Pay {
  // Somebody of another group has nothing to do with this one.
  const [from, to] = [said.from, said.to].map((id) => (group.people.some((p) => p.id === id) ? id : undefined));
  const list = movesOf(group, items).filter((m) => (!from || m.from === from) && (!to || m.to === to));
  const best = list.find((m) => m.from === ME || m.to === ME) ?? list[0];
  const other = (than: string): string => group.people.find((p) => p.id !== than)?.id ?? ME;
  if (best) return { from: best.from, to: best.to };
  return from ? { from, to: to ?? other(from) } : { from: to ? other(to) : ME, to: to ?? other(ME) };
}

/** What the group is used to, or friends. */
function usualCategory(data: Data, items: readonly Txn[]): string {
  const last = items.reduce<Txn | undefined>((a, t) => (t.categoryId && t.createdAt >= (a?.createdAt ?? 0) ? t : a), undefined);
  return [last?.categoryId, 'cat-friends', MISC_ID].find((id) => data.categories.some((c) => c.id === id && !c.hidden)) ?? data.categories[0]!.id;
}

/** One question about the people, with a second way to answer it. */
const Ask = ({ title, other, on = false, onOther, children }: { title: string; other?: string; on?: boolean; onOther?: () => void; children: ReactNode }) => (
  <section className="who">
    <header><h3>{title}</h3>{other && <button type="button" className="other-way" aria-pressed={on} onClick={onOther}>{other}</button>}</header>
    {children}
  </section>
);

/** What is wrong with the amounts of several people, or null. */
const gapText = (gap: Rial): string => (gap > 0 ? `${toman(gap)} تومان هنوز مالِ کسی نیست.` : `${toman(-gap)} تومان بیشتر از کلِ خرج شد.`);

type Panel = 'none' | 'group' | 'from' | 'day' | 'category';
const WAYS: readonly (readonly ['cost' | 'back', string])[] = [['cost', 'خرج کردیم'], ['back', 'صاف کردیم']];

function Cost({ first, id, draft, naming }: { first: Group } & CostStart) {
  const data = useData();
  const today = useStore((s) => s.today);
  const lastAccount = useStore((s) => s.prefs.lastAccount);
  const [old] = useState(() => [...data.shared, ...data.txns].find((t) => t.id === id));
  const was = old?.shared;
  /** It is in the books of the user already, so it is known that the money went out of their pocket, or into it. */
  const known = old && !was ? draft?.way ?? old.kind : null;
  const active = data.accounts.filter((a) => a.active);

  const [group, setGroup] = useState(first);
  const items = itemsOf(data, group);
  const start = (g: Group, of: readonly Txn[]): { who: Who; pay: Pay } => ({
    who: whoOf(g, was, known || draft ? ME : usualPayer(of)),
    pay: was?.back ? { from: Object.keys(was.paid)[0]!, to: Object.keys(was.parts)[0]! }
      : payOf(g, of, { ...(known === 'out' ? { from: ME } : draft?.from ? { from: draft.from } : {}), ...(known === 'in' ? { to: ME } : draft?.to ? { to: draft.to } : {}) }),
  });
  const [{ who, pay }, set] = useState(() => start(first, items));
  const setWho = (patch: Partial<Who>): void => set({ who: { ...who, ...patch }, pay });
  const setPay = (patch: Partial<Pay>): void => set({ who, pay: { ...pay, ...patch } });

  const [back, setBack] = useState(was ? Boolean(was.back) : draft?.back ?? known === 'in');
  const [amount, setAmount] = useState<Rial>(draft?.amount || (was ? sum(was.paid) : old?.amount ?? 0));
  /** An amount that the app itself has worked out needs no question about it. */
  const [offered, setOffered] = useState(draft?.from ? draft.amount : old?.amount);
  const [accountId, setAccountId] = useState((draft?.accountId || old?.accountId || (active.find((a) => a.id === lastAccount) ?? active[0] ?? data.accounts[0])?.id) ?? '');
  const [day, setDay] = useState(draft?.day ?? old?.day ?? today);
  const [timed, setTimed] = useState(Boolean(draft ? draft.timed : old && hasHour(old)));
  /** As long as nobody has said an hour, this one only stands in the field. */
  const [time, setTime] = useState(() => (timed ? draft?.time ?? old!.time : day === today ? now().time : '12:00'));
  const [note, setNote] = useState(draft?.note ?? old?.note ?? '');
  const [category, setCategory] = useState(draft?.categoryId ?? old?.categoryId);
  const categoryId = category ?? usualCategory(data, items);
  const [panel, setPanel] = useState<Panel>('none');
  /** How many times saving was tried with something missing. */
  const [asked, setAsked] = useState(0);
  const saving = useSave();
  const field = useRef<HTMLInputElement>(null);
  const [brought] = useState(() => saysMore(draft, old));
  const changed = useChanged(group.id, who, pay, back, amount, accountId, day, time, note.trim(), category) || brought;

  /** When everyone has an own amount, nobody has to add them up. */
  const added = !back && who.own && who.among.every((p) => who.parts[p]) ? sum(who.parts, who.among) : 0;
  const total = amount || added;
  const parts = splitCost(total, who.among, who.own ? who.parts : {});
  const paid = who.several && who.payers.length > 1 ? splitCost(total, who.payers, who.paid) : { [who.payers[0]!]: total };
  const fromMe = back ? pay.from === ME : who.payers.includes(ME);
  const toMe = back && pay.to === ME;
  const called = (p: string): string => calledOf(group, p);
  const opened = fromMe || toMe ? data.accounts.find((a) => a.id === accountId) : undefined;
  /** The user has said that it was before the balance was typed in. */
  const early = (draft ? draft.early : old?.early) && opened?.openedAt.startsWith(day) ? true : undefined;
  const kind = toMe ? 'in' : 'out';
  /** What went out of the user's own pocket, or into it. */
  const mine = back ? (fromMe || toMe ? total : 0) : paid?.[ME] ?? 0;
  const hour = timed ? time : undefined;
  const { look, ask } = useKnown(data);
  /** What is known already about something new that the user paid or got. */
  const found = old || early || !mine ? null : look({ kind, accountId, amount: mine }, day, hour);
  /** When it was. As long as nobody has said the hour, it is worked out from what is known about that day. */
  const when: Moment = { day, time: hour ?? (old?.day === day ? old.time : found?.time ?? hourFor({ kind, accountId, amount: mine }, day, now(), opened ? [opened] : [], data.typed)) };
  const where = { kind, amount: mine, accountId: mine ? accountId : '', ...when, early } as const;

  const save = (): void => {
    if (!total) field.current!.focus({ preventScroll: true });
    if (!total || (back ? pay.from === pay.to : !parts || !paid)) return setAsked(asked + 1);
    const shared: Shared = back
      ? { group: group.id, paid: { [pay.from]: total }, parts: { [pay.to]: total }, back: true }
      : { group: group.id, paid: noZeros(paid!), parts: noZeros(parts!) };
    const fields: Fields = {
      ...where, shared, note: back ? undefined : note.trim() || undefined, categoryId: back ? undefined : categoryId, source: undefined,
      // Money that was only moved between the own accounts has these, and it may turn out to have been for others.
      toId: undefined, fee: undefined,
    };
    const own = back ? 0 : shared.parts[ME] ?? 0;
    const text = back
      ? `${called(pay.from)} ${short(total)} تومان به ${called(pay.to)} ${fromMe ? 'دادی' : 'داد'}`
      : own ? `ثبت شد؛ سهمِ تو ${short(own)} تومان` : mine ? 'ثبت شد؛ همه‌اش را از بقیه می‌گیری' : 'ثبت شد';
    saving(async () => {
      const told = found?.isSame ? found.told : null;
      if (old || told) {
        const more = await changeTxn((old ?? told)!, told ? { ...fields, day: told.day, time: told.time, note: fields.note ?? told.note } : fields);
        const { txns } = dataOf(getState().records);
        const rest = naming && unnamed(txns).length;
        if (rest) {
          forgetKept(old!.id);
          return () => openSheet({ kind: 'name', first: naming });
        }
        say(naming ? 'همه‌ی خرج‌ها اسم دارند' : more ?? (was ? 'تغییر ذخیره شد' : text), naming || was ? { icon: 'check' } : { icon: back ? 'swap' : group.icon });
        return;
      }
      const t = await addTxn(fields);
      const { records } = getState();
      const news = own ? newsOf(dataOf(records), categoryId, day, today, own) : null;
      sayRecorded(t, news?.warn ? news.text : text, news?.warn);
    });
  };
  /** Not shared after all: it was all for the user. What was changed in the sheet meanwhile holds for it, too. */
  const alone = (): void => saving(async () => {
    const now = { ...old!, ...(mine ? where : {}) };
    // Money that was given back has no name of its own. It may have had one before.
    const before = old!.past?.find((p) => !p.shared && p.kind === now.kind);
    const name = back ? { note: before?.note, source: before?.source, categoryId: before?.categoryId } : { note: note.trim() || undefined, categoryId: category };
    await changeTxn(old!, { ...now, ...name, shared: undefined } as Fields);
    say('از دُنگی بیرون آمد؛ حالا یک موردِ معمولی است');
  });

  const togglePayer = (p: string): void => {
    if (!who.several) return setWho({ payers: [p] });
    const payers = who.payers.includes(p) ? who.payers.filter((x) => x !== p) : group.people.map((x) => x.id).filter((x) => x === p || who.payers.includes(x));
    if (payers.length) setWho({ payers });
  };
  const toggleAmong = (p: string): void => setWho({ among: who.among.includes(p) ? who.among.filter((x) => x !== p) : group.people.map((x) => x.id).filter((x) => x === p || who.among.includes(x)) });
  const chip = (to: Panel, icon: string, text: string, label: string) => <Chip icon={icon} label={label} text={text} open={panel === to} onTap={() => setPanel(panel === to ? 'none' : to)} />;
  const moves = back && !amount && !asked && !old ? movesOf(group, items) : [];
  const each = parts && who.among.length > 1 && !who.own ? parts[who.among.at(-1)!]! : 0;

  return (
    <Sheet tall title={known === 'in' ? 'کی پس داد؟' : old ? 'ویرایشِ دُنگی' : 'دُنگی'} about={known === 'in' ? 'cost' : undefined} onClose={closeSheet} unsaved={old ? changed && 'change' : (total > 0 || note.trim() !== '') && 'new'} head={known !== 'in' && (
      <Kinds label="نوع" value={back ? 'back' : 'cost'} of={WAYS} onPick={(way) => { setBack(way === 'back'); setPanel('none'); setAsked(0); }} />
    )} foot={
      <>
        {was && <button type="button" className="plain danger" onClick={() => saving(() => removeTxn(old!))}><Icon name="trash" size={20} />پاک کن</button>}
        <button type="button" className="main" onClick={save}>{was ? 'ذخیره' : 'ثبت'}</button>
      </>
    }>
      <AmountZone ref={field} first={!total} known={offered} value={amount} onChange={setAmount} missed={asked} onEnter={() => field.current!.blur()}>
        {known !== 'in' && <Info of="cost" />}
        {!amount && added > 0 && <p className="amount-words">جمعِ سهم‌ها {toman(added)} تومان است</p>}
        {moves.length > 0 && (
          <div className="often">
            {moves.map((m) => (
              <button type="button" key={`${m.from}${m.to}`} onClick={() => { setPay({ from: m.from, to: m.to }); setAmount(m.amount); setOffered(m.amount); }}><Head group={group} id={m.from} />{called(m.from)} به {called(m.to)}، {short(m.amount)}</button>
            ))}
          </div>
        )}
      </AmountZone>
      {!back && <input className="what" aria-label="چی بود؟" placeholder="چی بود؟ ناهار، بنزین…" value={note} maxLength={120} enterKeyHint="done" onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />}

      <div className="chips">
        {was ? <Chip icon={group.icon} label="جمع" text={group.name} open={false} onTap={() => go('group', `id=${group.id}`)} /> : chip('group', group.icon, group.name, 'جمع')}
        {(fromMe || toMe) && chip('from', 'wallet', nameOf(data.accounts, accountId), toMe ? 'به حسابِ' : 'از حسابِ')}
        {chip('day', 'calendar', `${dayLabel(day, today)}${early ? '، قبل از شروع' : timed ? `، ${fa(time)}` : ''}`, 'زمان')}
      </div>
      {panel === 'none' && found && ask(found)}
      {!early && opened && !found?.isSame && !found?.isPart && <StaysSame account={opened} at={when} typed={typedLater({ id: old?.id ?? '', ...where, accountId, ...(old ? { createdAt: old.createdAt, sms: old.sms } : {}) }, accountId, data.typed)} />}
      <div className="panel">
        {panel === 'group' && (
          <div className="choices">
            {data.groups.filter((g) => !g.done || g.id === group.id).map((g) => (
              <button type="button" key={g.id} aria-pressed={g.id === group.id} onClick={() => {
                if (g.id !== group.id) {
                  setGroup(g);
                  set(start(g, itemsOf(data, g)));
                }
                setPanel('none');
              }}><b>{g.name}</b><small>{fa(g.people.length)} نفر</small></button>
            ))}
            <button type="button" onClick={() => openSheet({ kind: 'group', cost: { ...(id ? { id } : {}), ...(naming ? { naming } : {}), draft: { ...draft, back, amount, accountId, day, time, timed, early: Boolean(early), note, ...(category ? { categoryId: category } : {}) } } })}><b>جمعِ تازه</b><Icon name="plus" size={20} /></button>
          </div>
        )}
        {panel === 'from' && <AccountPick data={data} picked={accountId} onPick={(a) => { setAccountId(a); setPanel('none'); }} />}
        {panel === 'day' && <DayPick day={day} time={time} today={today} onPick={(d, t) => { setDay(d); setTime(t); if (t !== time) setTimed(true); if (d !== day) setPanel('none'); }} />}
      </div>

      {back ? (
        <>
          {!known && <Ask title="کی داد؟"><People label="کی داد؟" group={group} mark="coin" picked={[pay.from]} onPick={(p) => setPay({ from: p, ...(p === pay.to ? { to: pay.from } : {}) })} /></Ask>}
          {known === 'in'
            ? <Ask title="از کی گرفتی؟"><People label="از کی گرفتی؟" group={group} mark="coin" picked={[pay.from]} onPick={(p) => { if (p !== ME) setPay({ from: p }); }} /></Ask>
            : <Ask title="به کی؟"><People label="به کی؟" group={group} mark="tick" picked={[pay.to]} onPick={(p) => { if (p !== pay.from) setPay({ to: p }); else if (!known) setPay({ from: pay.to, to: p }); }} /></Ask>}
        </>
      ) : (
        <>
          {!known && (
            <Ask title="کی داد؟" other="چند نفر دادند" on={who.several} onOther={() => setWho(who.several ? { several: false, payers: [who.payers[0]!], paid: {} } : { several: true })}>
              <People label="کی داد؟" group={group} mark="coin" picked={who.payers} onPick={togglePayer} />
              {who.several && who.payers.length > 1 && <OwnAmounts label="هر کس چقدر داد" group={group} among={who.payers} amounts={who.paid} shares={paid} onChange={(amounts) => setWho({ paid: amounts })} />}
              {who.several && (who.payers.length > 1 ? total > 0 && !paid && <p className="hint warn">{gapText(total - sum(who.paid, who.payers))}</p> : <p className="hint">بقیه‌ی کسانی را که پول داده‌اند هم بزن.</p>)}
            </Ask>
          )}
          <Ask title="برای کی بود؟" other="سهم‌ها فرق دارد" on={who.own} onOther={() => setWho({ own: !who.own })}>
            <People label="برای کی بود؟" group={group} mark="tick" picked={who.among} onPick={toggleAmong} onAll={(all) => setWho({ among: all ? group.people.map((p) => p.id) : [] })} />
            {who.own && who.among.length > 0 && <OwnAmounts label="سهمِ هر کس" group={group} among={who.among} amounts={who.parts} shares={parts} onChange={(amounts) => setWho({ parts: amounts })} />}
            <div className="who-end">
              {who.among.length === 0 ? <p key={asked} className={asked ? 'hint warn nope' : 'hint'}>دستِ‌کم یک نفر را بزن.</p>
                : total > 0 && !parts ? <p key={asked} className={asked ? 'hint warn nope' : 'hint warn'}>{gapText(total - sum(who.parts, who.among))}</p>
                  : <p className="hint">{who.own ? 'جای خالی یعنی باقیِ خرج، مساوی.' : each > 0 ? `نفری ${toman(each)} تومان` : 'مساوی بینِ همه‌ی این‌ها'}</p>}
              {who.among.includes(ME) && chip('category', data.categories.find((c) => c.id === categoryId)?.icon ?? 'shapes', `سهمِ تو: ${nameOf(data.categories, categoryId)}`, 'دسته')}
            </div>
            {panel === 'category' && <Tiles items={usableTiles(data, categoryId)} picked={categoryId} onPick={(c) => { setCategory(c); setPanel('none'); }} />}
          </Ask>
        </>
      )}
      {was && old!.amount > 0 && <button type="button" className="link" onClick={alone}>دُنگی نبود؛ از این جمع بیرونش بیاور</button>}
    </Sheet>
  );
}

export function CostSheet({ group: at, ...cost }: { group?: string | undefined; id?: string | undefined; draft?: CostStart['draft'] | undefined; naming?: CostStart['naming'] | undefined }) {
  const data = useData();
  const [first] = useState(() => {
    const id = data.shared.find((t) => t.id === cost.id)?.shared!.group ?? at;
    return data.groups.find((g) => g.id === id) ?? usualGroup(data.groups, data.shared);
  });
  const start = Object.fromEntries(Object.entries(cost).filter(([, value]) => value !== undefined)) as CostStart;
  return first ? <Cost first={first} {...start} /> : <GroupSheet cost={start} />;
}

/** What people share most. One tap gives a group its name and its picture. */
const USUAL: readonly (readonly [string, IconName])[] = [['سفر', 'plane'], ['ناهار', 'food'], ['کافه', 'coffee'], ['مهمانی', 'cake'], ['خانه', 'home'], ['هدیه', 'gift']];
const LONGEST_NAME = 24;
const TOGETHER = /[،,؛;\n]| و /;

interface Row { key: number; id: string | null; name: string }
let rows = 0;
const newRow = (name = '', id: string | null = null): Row => ({ key: ++rows, id, name });

/** Without a name of its own a group is called after its people. */
const calledAfter = (people: readonly Person[]): string => {
  const [a, b, ...more] = people.filter((p) => p.id !== ME).map((p) => p.name);
  return `با ${[a, b].filter(Boolean).join(' و ')}${more.length ? ' و بقیه' : ''}`;
};

export function GroupSheet({ id, cost }: { id?: string | undefined; cost?: CostStart | undefined }) {
  const data = useData();
  const old = data.groups.find((g) => g.id === id);
  /** Whoever has a part in something cannot be taken out any more. */
  const used = new Set(old ? itemsOf(data, old).flatMap(({ shared }) => [...Object.keys(shared!.paid), ...Object.keys(shared!.parts)]) : []);
  const [name, setName] = useState(old?.name ?? '');
  const [icon, setIcon] = useState(old?.icon ?? 'pizza');
  const [icons, setIcons] = useState(false);
  const [list, setList] = useState<readonly Row[]>(() => [...(old?.people ?? []).filter((p) => p.id !== ME).map((p) => newRow(p.name, p.id)), newRow()]);
  const [done, setDone] = useState(Boolean(old?.done));
  const [asked, setAsked] = useState(0);
  const saving = useSave();
  const [brought] = useState(() => saysMore(cost?.draft, data.txns.find((t) => t.id === cost?.id)));
  const changed = useChanged(name.trim(), icon, list.map((r) => [r.id, r.name.trim()]).filter(([, n]) => n), done) || brought;

  const box = useRef<HTMLUListElement>(null);
  /** The row that is typed in next. */
  const [next, setNext] = useState<number | null>(null);
  useLayoutEffect(() => {
    if (next === null) return;
    box.current!.querySelector<HTMLElement>(`[data-row="${next}"]`)?.focus();
    setNext(null);
  }, [next]);

  /** There is always one empty row at the end. */
  const setRows = (changed: readonly Row[]): void => setList(changed.at(-1)?.name ? [...changed, newRow()] : changed);
  const type = (row: Row, text: string): void => {
    if (!TOGETHER.test(text)) return setRows(list.map((r) => (r === row ? { ...r, name: text } : r)));
    const at = list.indexOf(row);
    // Who stands in another row already is not a second person.
    const there = new Set(list.filter((r) => r !== row).map((r) => r.name.trim()));
    const [first = '', ...more] = namesIn(text).filter((n) => !there.has(n));
    const changed = [...list.slice(0, at), { ...row, name: first }, ...more.map((n) => newRow(n)), ...list.slice(at + 1)];
    const end = changed.at(-1)?.name ? [...changed, newRow()] : changed;
    setList(end);
    setNext(end.at(-1)!.key);
  };
  const add = (person: string): void => setRows([...list.slice(0, -1), { ...list.at(-1)!, name: person }]);
  const here = new Set(list.map((r) => r.name.trim()));
  const offered = [...new Set(data.groups.flatMap((g) => g.people).filter((p) => p.id !== ME).map((p) => p.name))].filter((n) => !here.has(n)).slice(0, 8);

  const people: Person[] = [{ id: ME, name: 'من' }];
  /** Whoever stands in one of the other rows, also in a later one, is somebody else. */
  const others = (row: Row): Person[] => list.filter((r) => r !== row && r.id).map((r) => ({ id: r.id!, name: r.name }));
  for (const r of list) {
    const text = r.name.replace(/\s+/g, ' ').trim() || (r.id && used.has(r.id) ? old!.people.find((p) => p.id === r.id)!.name : '');
    if (text) people.push(r.id ? { id: r.id, name: text } : personFor(text, data.groups, [...people, ...others(r)], () => `new-${r.key}`));
  }
  const save = (): void => {
    if (people.length < 2) return setAsked(asked + 1);
    const fields = { name: name.trim() || calledAfter(people), icon, people: people.map((p) => (p.id.startsWith('new-') ? { ...p, id: crypto.randomUUID() } : p)) };
    saving(async () => {
      if (old) {
        await change<Group>([old, { ...fields, done: done || undefined }]);
        say('تغییر ذخیره شد');
        return;
      }
      const group = await addGroup(fields);
      return cost ? () => openSheet({ kind: 'cost', group: group.id, ...cost }) : () => go('group', `id=${group.id}`);
    });
  };
  const remove = (): void => saving(async () => {
    await change<Group>([old!, { deleted: true }]);
    say('پاک شد', { icon: 'trash', undo: () => void change<Group>([old!, { deleted: undefined }]) });
    return () => go('accounts');
  });
  const shown: Group = { ...(old ?? { id: '', updatedAt: 0, by: '', type: 'group', createdAt: 0 }), name, icon, people: [{ id: ME, name: 'من' }, ...list.map((r): Person => ({ id: r.id ?? `new-${r.key}`, name: r.name }))] };

  return (
    <Sheet tall title={old ? 'تغییرِ این جمع' : 'با کی خرج می‌کنی؟'} about="people" onClose={closeSheet} unsaved={changed && (old ? 'change' : 'new')} foot={
      <>
        {old && !used.size && <button type="button" className="plain danger" onClick={remove}><Icon name="trash" size={20} />پاک کن</button>}
        <button type="button" className="main" onClick={save}>{old ? 'ذخیره' : cost ? 'ادامه' : 'بساز'}</button>
      </>
    }>
      {!old && (
        <div className="banks">
          {USUAL.map(([n, i]) => <button type="button" key={n} aria-pressed={name === n && icon === i} onClick={() => { setName(n); setIcon(i); }}><Icon name={i} size={20} />{n}</button>)}
        </div>
      )}
      <label className="field"><span>اسمِ این جمع</span><input value={name} maxLength={40} placeholder="مثل سفر شمال، یا خالی بگذار" enterKeyHint="done" onChange={(e) => setName(e.target.value)} /></label>
      {icons ? (
        <div className="icons" role="group" aria-label="شکل">
          {(['pizza', ...CATEGORY_ICONS] as const).map((i) => <button type="button" key={i} aria-label={ICON_NAMES[i]} aria-pressed={i === icon} onClick={() => setIcon(i)}><Patch icon={i} /></button>)}
        </div>
      ) : <button type="button" className="change-icon" onClick={() => setIcons(true)}><Patch icon={icon} />عوض کردنِ شکل</button>}

      <section className="who">
        <header><h3>آدم‌ها</h3><small className="soft">خودت هم هستی</small></header>
        {offered.length > 0 && <div className="banks">{offered.map((n) => <button type="button" key={n} onClick={() => add(n)}><Icon name="plus" size={16} />{n}</button>)}</div>}
        <ul className="names" ref={box}>
          {list.map((r, i) => {
            const last = i === list.length - 1;
            return (
              <li key={r.key}>
                {last ? <span className="head" aria-hidden="true"><Icon name="plus" size={20} /></span> : <Head group={shown} id={r.id ?? `new-${r.key}`} />}
                <input data-row={r.key} aria-label={last ? 'اسمِ نفرِ بعد' : `اسمِ نفرِ ${fa(i + 1)}`} placeholder={last ? (i ? 'نفر بعد' : 'مثل سارا، رضا، مینا') : ''} value={r.name} maxLength={last ? 200 : LONGEST_NAME} enterKeyHint={last && !r.name ? 'done' : 'next'}
                  onChange={(e) => type(r, e.target.value)} onKeyDown={(e) => {
                    if (e.key !== 'Enter') return;
                    e.preventDefault();
                    if (last) e.currentTarget.blur();
                    else setNext(list[i + 1]!.key);
                  }} />
                {!last && !(r.id && used.has(r.id)) && <button type="button" className="round" aria-label={`برداشتنِ ${r.name}`} onClick={() => setList(list.filter((x) => x !== r))}><Icon name="x" size={20} /></button>}
              </li>
            );
          })}
        </ul>
        {asked > 0 && people.length < 2 && <p key={asked} className="hint warn nope">اسمِ دستِ‌کم یک نفرِ دیگر را بنویس.</p>}
        {used.size > 0 && <p className="hint">کسی که در خرج‌ها هست برداشته نمی‌شود؛ اسمش را می‌شود عوض کرد.</p>}
      </section>
      {old && <label className="check"><input type="checkbox" checked={done} onChange={(e) => setDone(e.target.checked)} />
        <span>تمام شد؛ کنارش بگذار<small>از فهرست‌ها کنار می‌رود، ولی حسابش می‌ماند.</small></span></label>}
    </Sheet>
  );
}
