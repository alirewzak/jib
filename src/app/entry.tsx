import { useRef, useState } from 'react';
import type { Fields } from '../core/change.ts';
import { fa } from '../core/digits.ts';
import { type Frequent, frequent, guessFor, unnamed } from '../core/ledger.ts';
import { type Account, ME, MISC_ID, type Source, SOURCES, type Txn } from '../core/model.ts';
import { type Rial, toman } from '../core/money.ts';
import { type Day, dayLabel, now } from '../core/shamsi.ts';
import { hasHour, hourFor, typedLater } from '../core/typed.ts';
import { SPLIT, splitUp } from './cost.tsx';
import { Info } from './info.tsx';
import { Jib } from './mascot.tsx';
import { AmountZone, Chip, Icon, Kinds, Money, nameOf, Patch, Tiles, type Tile, TomanField, usableTiles } from './parts.tsx';
import { AccountPick, DayPick, StaysSame, useKnown } from './picks.tsx';
import { changeTxn, nameTold, recordTxn, removeTxn } from './record.ts';
import { Sheet, useChanged } from './sheet.tsx';
import { change, type Data, useData, useStore } from './store.ts';
import { closeSheet, forgetKept, openSheet, say, useSave } from './ui.ts';

/** One of the side questions, or none: then the pictures are there to tap. */
type Panel = 'none' | 'from' | 'to' | 'day' | 'note' | 'fee';

const LATER: Tile = { id: '', name: 'بعداً می‌گویم', icon: 'clock' };
/** Money that came in may be somebody's part, as soon as there is anybody to share costs with. */
const backTiles = (data: Data, tiles: readonly Tile[]): Tile[] => [...tiles, ...(data.groups.some((g) => !g.done) ? [SPLIT] : [])];
const KINDS: readonly [Txn['kind'], string][] = [['out', 'خرج کردم'], ['in', 'پول آمد'], ['move', 'جابه‌جا کردم']];

/** Amount first, then one tap on what it was for. That tap saves. An old item is changed in the same place. */
export function EntrySheet({ id, day: onDay }: { id?: string | undefined; day?: Day | undefined }) {
  const data = useData();
  const today = useStore((s) => s.today);
  const lastAccount = useStore((s) => s.prefs.lastAccount);
  const [old] = useState(() => data.txns.find((t) => t.id === id));
  const active = data.accounts.filter((a) => a.active);

  const [kind, setKind] = useState<Txn['kind']>(old?.kind ?? 'out');
  const [amount, setAmount] = useState<Rial>(old?.amount ?? 0);
  const [fee, setFee] = useState<Rial | null>(old?.fee ?? null);
  const [accountId, setAccountId] = useState(old?.accountId ?? (active.find((a) => a.id === lastAccount) ?? active[0] ?? data.accounts[0])?.id ?? '');
  /** Whether that is what the user said, or only what the app begins with. */
  const [chosen, setChosen] = useState(false);
  const [toId, setToId] = useState(old?.toId ?? active.find((a) => a.id !== accountId)?.id ?? '');
  const [day, setDay] = useState(old?.day ?? onDay ?? today);
  const [timed, setTimed] = useState(Boolean(old && hasHour(old)));
  /** As long as nobody has said an hour, this one only stands in the field. */
  const [time, setTime] = useState(() => (timed ? old!.time : day === today ? now().time : '12:00'));
  const [note, setNote] = useState(old?.note ?? '');
  const [early, setEarly] = useState(Boolean(old?.early));
  const [categoryId, setCategoryId] = useState(old?.categoryId);
  const [source, setSource] = useState<Source | undefined>(old?.source);
  const [panel, setPanel] = useState<Panel>('none');
  /** How many times saving was tried with something missing. */
  const [asked, setAsked] = useState(0);
  const saving = useSave();
  const typed = useChanged(amount, note.trim(), fee);
  const changed = useChanged(kind, accountId, toId, day, time, early, categoryId, source) || typed;

  const field = useRef<HTMLInputElement>(null);
  const type = (): void => field.current!.focus({ preventScroll: true });
  /** Back from a side question. As long as there is no amount, that is what comes next. */
  const back = (): void => {
    setPanel('none');
    if (!amount) type();
  };
  const main = panel === 'none';

  /** Whether the two accounts have changed places. */
  const turned = useRef(false);
  /** Money that came into an account did so as well when it is called a move, and the other way round. */
  const pickKind = (k: Txn['kind']): void => {
    if (k !== kind) {
      const turn = old?.kind === 'move' ? k === 'in' : k === 'move' && kind === 'in';
      if (turn !== turned.current) {
        setAccountId(toId);
        setToId(accountId);
      }
      turned.current = turn;
      setKind(k);
    }
    setPanel('none');
  };

  const account = (a: string): Account | undefined => data.accounts.find((x) => x.id === a);
  const onFirstDay = kind !== 'move' && Boolean(account(accountId)?.openedAt.startsWith(day));
  /** On the first day itself only the user knows whether it was before the balance was typed in. */
  const before = early && onFirstDay;
  const cost = kind === 'move' ? fee ?? 0 : 0;
  const what: Pick<Txn, 'kind' | 'accountId' | 'toId' | 'amount' | 'fee'> = { kind, accountId, amount, toId: kind === 'move' ? toId : undefined, fee: cost || undefined };
  const { look, ask } = useKnown(data);
  const hour = timed ? time : undefined;
  /** What is known about something new already. Whatever was before the start is in none of that. */
  const known = old || before ? null : look(what, day, hour);
  /** When it was. As long as nobody has said the hour, it is worked out from what is known about that day. */
  const when = { day, time: hour ?? (old?.day === day ? old.time : known?.time ?? hourFor(what, day, now(), data.accounts, data.typed)) };
  const save = (name: Partial<Txn>): void => {
    const isUnclear = kind === 'in' && name.source === 'refund' && !name.categoryId;
    if (!amount) type();
    else if (isUnclear) setPanel('none');
    if (!amount || (kind === 'move' && accountId === toId) || isUnclear) return setAsked(asked + 1);
    const fields: Fields = {
      ...what, ...when,
      note: note.trim() || undefined,
      early: before ? true as const : undefined,
      source: kind === 'in' ? name.source : undefined,
      categoryId: kind === 'move' ? (cost ? MISC_ID : undefined) : (kind === 'out' || name.source === 'refund') && name.categoryId || undefined,
    };
    saving(async () => (old ? say(await changeTxn(old, fields) ?? 'تغییر ذخیره شد') : known?.isSame ? nameTold(known.told!, fields) : recordTxn(fields)));
  };

  const pickCategory = (picked: string): void => (old ? setCategoryId(picked) : save({ categoryId: picked, source: 'refund' }));
  const pickSource = (picked: string): void => {
    setSource(picked as Source);
    if (!old && picked !== 'refund') save({ source: picked as Source });
  };
  const often = !old && kind === 'out' ? frequent(data.txns, today).filter((f) => active.some((a) => a.id === f.accountId)) : [];
  /** What is bought again and again is paid from where it always was, unless the user has said something else in this sheet. */
  const again = (f: Frequent): void => saving(() => {
    const it = { kind: 'out' as const, amount: f.amount, accountId: chosen ? accountId : f.accountId };
    const isEarly = before && account(it.accountId)?.openedAt.startsWith(day);
    const { told, isSame, time: at } = look(it, day, hour);
    const fields: Fields = { ...it, day, time: at, categoryId: f.categoryId, note: note.trim() || f.note, early: isEarly ? true : undefined };
    return isSame && !isEarly ? nameTold(told!, fields) : recordTxn(fields);
  });
  const chip = (to: Panel, icon: string, text: string, label: string) => <Chip icon={icon} label={label} text={text} open={panel === to} onTap={() => setPanel(main ? to : 'none')} />;
  /** Several people share it. What was typed so far goes along. */
  const share = (): void => openSheet(splitUp(data, {
    ...(old ? { id: old.id } : {}),
    draft: {
      way: kind === 'in' ? 'in' : 'out', amount, accountId, day, time, timed, early: before, note: note.trim(),
      ...(kind === 'in' ? { back: true, to: ME } : categoryId ? { categoryId } : {}),
    },
  }));

  return (
    <Sheet tall title={old ? 'ویرایش' : 'چی شد؟'} onClose={closeSheet} unsaved={old ? changed && 'change' : typed && 'new'} head={
      <Kinds label="نوع" value={kind} onPick={pickKind} of={KINDS.filter(([k]) => k !== 'move' || active.length > 1 || old?.kind === 'move')} />
    } foot={(old || kind === 'move') && (
      <>
        {old && <button type="button" className="plain danger" onClick={() => saving(() => removeTxn(old))}><Icon name="trash" size={20} />پاک کن</button>}
        <button type="button" className="main" onClick={() => save({ categoryId, source })}>{old ? 'ذخیره' : 'ثبتِ جابه‌جایی'}</button>
      </>
    )}>
      <AmountZone ref={field} first={!old} known={old?.amount} value={amount} onChange={setAmount} missed={asked}
        onEnter={() => (old || kind === 'move' ? save({ categoryId, source }) : field.current!.closest('dialog')!.querySelector<HTMLElement>('.tile')?.focus())}>
        <Info of={old ? 'oldEntry' : 'entry'} />
        {main && !amount && !asked && often.length > 0 && (
          <div className="often">
            {often.map((f) => (
              <button type="button" key={`${f.categoryId}${f.amount}${f.note}`} onClick={() => again(f)}>
                <Patch icon={data.categories.find((c) => c.id === f.categoryId)?.icon ?? 'shapes'} size={14} />
                {f.note ?? nameOf(data.categories, f.categoryId)}، {toman(f.amount)}{!chosen && f.accountId !== accountId && ` از ${nameOf(data.accounts, f.accountId)}`}
              </button>
            ))}
          </div>
        )}
      </AmountZone>

      <div className="chips">
        {chip('from', 'wallet', `${kind === 'move' ? 'از ' : ''}${nameOf(data.accounts, accountId)}`, kind === 'in' ? 'به حسابِ' : 'از حسابِ')}
        {kind === 'move' && chip('to', 'next', `به ${nameOf(data.accounts, toId)}`, 'به حسابِ')}
        {chip('day', 'calendar', `${dayLabel(day, today)}${before ? '، قبل از شروع' : timed ? `، ${fa(time)}` : ''}`, 'زمان')}
        {kind === 'move'
          ? chip('fee', 'tag', fee ? `کارمزد ${toman(fee)}` : 'کارمزد', 'کارمزد')
          : chip('note', 'note', note.trim() || 'یادداشت', 'یادداشت')}
      </div>
      {main && known && ask(known)}
      {kind !== 'move' && !before && !known?.isSame && !known?.isPart && (
        <StaysSame account={account(accountId)} at={when} typed={typedLater({ id: old?.id ?? '', kind, accountId, amount, ...when, ...(old ? { createdAt: old.createdAt, sms: old.sms } : {}) }, accountId, data.typed)} />
      )}
      {kind === 'move' && asked > 0 && accountId === toId && <p className="hint warn">دو حسابِ متفاوت انتخاب کن.</p>}

      {main && !old && kind !== 'move' && <p className="ask-for">{kind === 'out' ? 'برای چی بود؟' : 'از کجا آمد؟'} یکی را بزن تا ثبت شود.</p>}
      {main && kind === 'out' && <Tiles wave={!old && amount > 0} items={[...usableTiles(data, categoryId), SPLIT, ...(old ? [] : [LATER])]} picked={old ? categoryId ?? '' : undefined}
        onPick={(picked) => (picked === SPLIT.id ? share() : pickCategory(picked))} />}
      {main && kind === 'in' && <Tiles wave={!old && amount > 0} items={backTiles(data, SOURCES)} picked={source ?? ''}
        onPick={(picked) => (picked === SPLIT.id ? share() : pickSource(picked))} />}
      {main && kind === 'in' && source === 'refund' && (
        <>
          <p key={asked} className={asked && amount && !categoryId ? 'ask small warn nope' : 'ask small'}>پولِ کدام خرید برگشت؟</p>
          <Tiles items={usableTiles(data, categoryId)} picked={old ? categoryId ?? '' : undefined} onPick={pickCategory} />
        </>
      )}

      <div className="panel">
        {panel === 'from' && <AccountPick data={data} picked={accountId} onPick={(a) => { setAccountId(a); setChosen(true); back(); }} />}
        {panel === 'to' && <AccountPick data={data} picked={toId} onPick={(a) => { setToId(a); back(); }} />}
        {panel === 'day' && <DayPick day={day} time={time} today={today} onPick={(d, t) => {
          setDay(d);
          setTime(t);
          if (t !== time) setTimed(true);
          // On the first day there is one more question, and it stands below.
          if (d !== day && !(kind !== 'move' && account(accountId)?.openedAt.startsWith(d))) back();
        }} />}
        {panel === 'day' && onFirstDay && (
          <label className="check"><input type="checkbox" checked={early} onChange={(e) => { setEarly(e.target.checked); back(); }} />
            <span>قبل از شروعِ برنامه بوده؛ پولِ حساب را عوض نکن</span></label>
        )}
        {(panel === 'note' || panel === 'fee') && (
          <form className="note" onSubmit={(e) => { e.preventDefault(); back(); }}>
            {panel === 'note'
              ? <input autoFocus aria-label="یادداشت" value={note} maxLength={120} placeholder="مثل ناهار با همکارها" onChange={(e) => setNote(e.target.value)} />
              : <TomanField autoFocus aria-label="کارمزد، به تومان" placeholder="کارمزد، به تومان" value={fee} onChange={setFee} />}
            <button type="submit" className="main">تمام</button>
          </form>
        )}
      </div>
    </Sheet>
  );
}

const placeOf = (accounts: Account[], t: Txn, today: Day): string => [dayLabel(t.day, today), hasHour(t) && fa(t.time), nameOf(accounts, t.accountId)].filter(Boolean).join('، ');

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
  const guess = guessFor(t, data.txns);
  const likely = guess && (t.kind === 'out' ? usableTiles(data).find((c) => c.id === guess.categoryId) : SOURCES.find((s) => s.id === guess.source));
  const answer = async (patch: Partial<Txn>): Promise<void> => {
    await change<Txn>([t, patch]);
    forgetKept(t.id);
    if (list.length === 1 && !skipped.length) {
      closeSheet();
      say('همه‌ی خرج‌ها اسم دارند', { icon: 'check' });
    }
  };
  return (
    <Sheet title={list.length > 1 ? `${fa(list.length)} مورد مانده` : 'همین یکی مانده'} about="name" onClose={closeSheet} foot={
      <>
        <button type="button" className="plain" onClick={() => openSheet({ kind: 'entry', id: t.id })}><Icon name="note" size={20} />تغییر</button>
        <button type="button" className="plain" onClick={() => setSkipped([...skipped, t.id])}>فعلاً رد شو</button>
      </>
    }>
      <div key={t.id} className="slip receipt">
        <p className="ask"><b><Money rial={t.amount} /> تومان</b>{t.note && <strong>{t.note}</strong>}{t.kind === 'out' ? 'برای چی بود؟' : 'از کجا آمد؟'}</p>
        <p className="ask-sub">{placeOf(data.accounts, t, today)}</p>
      </div>
      {likely && (
        <button type="button" key={`again${t.id}`} className="again" onClick={() => void answer(guess!)}>
          <Patch icon={likely.icon} size={20} />
          <span><b>{guess!.note ?? likely.name}</b><small>مثلِ دفعه‌ی قبل</small></span>
          <i>همین است</i>
        </button>
      )}
      <Tiles key={`tiles${t.id}`} items={t.kind === 'out' ? [...usableTiles(data), SPLIT] : backTiles(data, SOURCES.filter((s) => s.id !== 'refund'))} onPick={(picked) => {
        if (picked === SPLIT.id) return openSheet(splitUp(data, { id: t.id, naming: first }));
        void answer(t.kind === 'out' ? { categoryId: picked } : { source: picked as Source });
      }} />
      {newShop && <p className="hint">خریدهای بعدیِ «{t.note}» را خودم همان‌جا می‌گذارم.</p>}
    </Sheet>
  );
}
