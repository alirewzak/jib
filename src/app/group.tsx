import { type CSSProperties, useRef } from 'react';
import { fa } from '../core/digits.ts';
import { sortNewest } from '../core/ledger.ts';
import { type Group, ME, type Txn } from '../core/model.ts';
import { inShort, type Rial, short, toman } from '../core/money.ts';
import { type Day, dayLabel, now } from '../core/shamsi.ts';
import { isEven, letterOf, type Payment, type Standing, standings } from '../core/split.ts';
import { itemsOf, movesOf } from './cost.tsx';
import { Lights, useGlow } from './glow.tsx';
import { Title } from './info.tsx';
import { Jib } from './mascot.tsx';
import { useRunning } from './motion.ts';
import { calledOf, Icon, Money, Patch } from './parts.tsx';
import { FromTo, Head, hueOfPerson } from './people.tsx';
import { giveText } from './platform.ts';
import { sayRecorded } from './record.ts';
import { addTxn, change, type Data, useData, useStore } from './store.ts';
import { go, openSheet, say, useRoute } from './ui.ts';

/** What somebody gets back or owes, in one or two words. */
const Owing = ({ balance }: { balance: Rial }) => (
  <span className="owing" data-way={isEven(balance) ? 'even' : balance > 0 ? 'gets' : 'owes'}>
    {isEven(balance) ? 'صاف' : <><b>{short(Math.abs(balance))}</b> <small>{balance > 0 ? 'طلب' : 'بدهی'}</small></>}
  </span>
);

const spentIn = (all: readonly Standing[]): Rial => all.reduce((sum, s) => sum + s.part, 0);
const own = (all: readonly Standing[]): Standing => all.find((s) => s.person.id === ME)!;

function GroupRow({ group, data, from }: { group: Group; data: Data; from: 'home' | 'accounts' }) {
  const items = itemsOf(data, group);
  const all = standings(group, items);
  const whole = spentIn(all);
  return (
    <button type="button" className="row" onClick={() => go('group', `id=${group.id}${from === 'home' ? '&from=home' : ''}`)}>
      <Patch icon={group.icon} />
      <span className="row-main"><b>{group.name}</b><small>{fa(group.people.length)} نفر{whole > 0 ? `، ${short(whole)} تومان` : ''}</small></span>
      {items.length > 0 && <Owing balance={own(all).balance} />}
    </button>
  );
}

/** On the first page: the groups that something is still going on in. */
export function GroupsBox() {
  const data = useData();
  const groups = data.groups.filter((g) => !g.done).slice(0, 3);
  if (!groups.length) return null;
  return (
    <section className="block">
      <header className="block-head"><Title of="groups">دُنگی</Title><button type="button" className="link" onClick={() => go('accounts')}>همه</button></header>
      <div className="receipt">{groups.map((g) => <GroupRow key={g.id} group={g} data={data} from="home" />)}</div>
    </section>
  );
}

/** On the page of the accounts: everyone the user shares costs with. */
export function Groups() {
  const data = useData();
  const [on, off] = [data.groups.filter((g) => !g.done), data.groups.filter((g) => g.done)];
  const add = <button type="button" className="plain" onClick={() => openSheet({ kind: 'group' })}><Icon name="plus" size={20} />جمعِ تازه</button>;
  return (
    <section className="block groups">
      <header className="block-head"><Title of="groups">دُنگی</Title></header>
      {on.length > 0 ? <div className="receipt">{on.map((g) => <GroupRow key={g.id} group={g} data={data} from="accounts" />)}</div> : (
        <div className="paper invite">
          <Patch icon="pizza" size={26} />
          <p>سفر، ناهار، خانه‌ی مشترک یا هدیه؛ هر جا چند نفر با هم خرج می‌کنید. بنویس کی چقدر داد و برای کی بود. من می‌گویم آخرش کی به کی چقدر بدهد.</p>
        </div>
      )}
      <div className="buttons">{add}</div>
      {off.length > 0 && (
        <details className="more"><summary>کنار گذاشته‌ها ({fa(off.length)})</summary><div className="receipt">{off.map((g) => <GroupRow key={g.id} group={g} data={data} from="accounts" />)}</div></details>
      )}
    </section>
  );
}

/** Where the user stands, on a card with the colours of the people; below it, on clear glass, where everyone stands. */
function Standings({ group, all }: { group: Group; all: readonly Standing[] }) {
  const { seen, card, spot } = useGlow(true);
  const number = useRef<HTMLElement>(null);
  const { balance, part } = own(all);
  const even = isEven(balance);
  const size = Math.abs(balance);
  useRunning(number, seen ? size : 0, 0, (at) => inShort(at, size).number);
  const most = Math.max(...all.map((s) => Math.abs(s.balance)), 1);
  const sorted = [...all].sort((a, b) => b.balance - a.balance);
  return (
    <div className="where-to">
      <div {...card}>
        <Lights spot={spot} hues={[...all].sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance)).map((s) => hueOfPerson(group.people, s.person.id))} />
        <div className="glow-sum">
          <h2>{even ? 'حسابِ تو' : balance > 0 ? 'باید به تو برگردد' : 'باید به بقیه بدهی'}</h2>
          {even ? <p><b className="even">صافِ صاف</b></p> : <p aria-label={`${short(size)} تومان`} role="text"><b ref={number}>{inShort(size).number}</b> {inShort(size).unit} تومان</p>}
          <p>خرجِ همه {short(spentIn(all))}، سهمِ تو {short(part)}</p>
        </div>
        <ul className="pane">
          {sorted.map((s, n) => (
            <li key={s.person.id} style={{ '--n': n, '--part': isEven(s.balance) ? 0 : Math.max(0.04, Math.abs(s.balance) / most) } as CSSProperties}>
              <div className="share">
                <Head group={group} id={s.person.id} />
                <span className="share-name"><span>{calledOf(group, s.person.id)}</span><small className="put">{s.paid ? `${short(s.paid)} خرج کرد${s.person.id === ME ? 'ی' : ''}` : ''}</small></span>
                <Owing balance={s.balance} />
                {/* What somebody gets back grows to one side of the middle, what they owe to the other. */}
                <span className="sides" aria-hidden="true"><span>{s.balance > 0 && <i data-hue="green" />}</span><span>{s.balance < 0 && <i data-hue="coral" />}</span></span>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function Settling({ group, moves, onShare }: { group: Group; moves: readonly Payment[]; onShare: () => void }) {
  const called = (id: string): string => calledOf(group, id);
  const busy = useRef(false);
  const settle = async ({ from, to, amount }: Payment): Promise<void> => {
    // The money of the user is in an account, so they have to say in which one.
    if (from === ME || to === ME) return openSheet({ kind: 'cost', group: group.id, draft: { back: true, from, to, amount } });
    if (busy.current) return;
    busy.current = true;
    const at = now();
    const t = await addTxn({ kind: 'out', accountId: '', amount: 0, day: at.day, time: at.time, shared: { group: group.id, paid: { [from]: amount }, parts: { [to]: amount }, back: true } })
      .finally(() => void (busy.current = false));
    sayRecorded(t, `${called(from)} ${short(amount)} تومان به ${called(to)} داد`);
  };
  return (
    <section className="block">
      <header className="block-head"><Title of="settle">چطور صاف شود</Title></header>
      <ul className="receipt settle">
        {moves.map((m) => (
          <li key={`${m.from}${m.to}`} className="row">
            <FromTo group={group} from={m.from} to={m.to} />
            <span className="row-main"><b><Money rial={m.amount} /></b><small>{m.from === ME ? `به ${called(m.to)} بده` : `${called(m.from)} به ${called(m.to)} بدهد`}</small></span>
            <button type="button" className="plain" onClick={() => void settle(m).catch(() => {})}>{m.from === ME ? 'دادم' : m.to === ME ? 'گرفتم' : 'داد'}</button>
          </li>
        ))}
      </ul>
      <div className="buttons"><button type="button" className="plain" onClick={onShare}><Icon name="share" size={20} />فرستادنِ حساب برای بقیه</button></div>
    </section>
  );
}

function CostRow({ t, group, today }: { t: Txn; group: Group; today: Day }) {
  const { paid, parts, back } = t.shared!;
  const [payers, among] = [Object.keys(paid), Object.keys(parts)];
  const called = (id: string): string => calledOf(group, id);
  const whole = Object.values(paid).reduce((sum, x) => sum + x, 0);
  const who = payers.length > 1 ? `${payers.map(called).join(' و ')} دادند` : `${called(payers[0]!)} ${payers[0] === ME ? 'دادی' : 'داد'}`;
  const whom = among.length === group.people.length ? '' : among.length > 2 ? `برای ${fa(among.length)} نفر` : `برای ${among.map(called).join(' و ')}`;
  return (
    <button type="button" className={back ? 'row move' : 'row'} onClick={() => openSheet({ kind: 'cost', id: t.id })}>
      {back ? <Patch icon="swap" /> : <Head group={group} id={payers[0]!} />}
      <span className="row-main">
        <b>{back ? `${called(payers[0]!)} به ${called(among[0]!)} ${payers[0] === ME ? 'دادی' : 'داد'}` : t.note || who}</b>
        <small>{[!back && t.note ? who : '', back ? '' : whom, dayLabel(t.day, today)].filter(Boolean).join('، ')}</small>
      </span>
      <span className="row-end"><Money rial={whole} /></span>
    </button>
  );
}

/** Everything about one group: where everyone stands, how to become even, and what was paid. */
export function GroupPage() {
  const data = useData();
  const today = useStore((s) => s.today);
  const { query } = useRoute();
  const group = data.groups.find((g) => g.id === query.get('id'));
  if (!group) {
    return <div className="page narrow"><div className="empty"><p>این جمع دیگر این‌جا نیست.</p><button type="button" className="main" onClick={() => go('accounts')}>برو به حساب‌ها</button></div></div>;
  }
  const items = itemsOf(data, group);
  const all = standings(group, items);
  const moves = movesOf(group, items);
  const share = async (): Promise<void> => {
    if (await giveText(letterOf(group, items)) === 'copied') say('متنِ حساب کپی شد؛ هر جا خواستی بچسبان', { icon: 'copy' });
  };
  const add = (): void => openSheet({ kind: 'cost', group: group.id });
  return (
    <div className={items.length ? 'page halves' : 'page narrow'}>
      <header className="page-head group-head">
        <button type="button" className="round" aria-label="برگشت" onClick={() => go(query.get('from') === 'home' ? 'home' : 'accounts')}><Icon name="prev" /></button>
        <Title of="group" as="h1">{group.name}</Title>
        <button type="button" className="round" aria-label="تغییرِ اسم و آدم‌ها" onClick={() => openSheet({ kind: 'group', id: group.id })}><Icon name="note" size={20} /></button>
      </header>
      {items.length === 0 ? (
        <div className="empty">
          <ul className="crew">{group.people.map((p) => <li key={p.id}><Head group={group} id={p.id} /><span>{calledOf(group, p.id)}</span></li>)}</ul>
          <p>اولین خرج را بنویس: چقدر شد، کی داد و برای کی بود.</p>
          <button type="button" className="main" onClick={add}>خرجِ تازه</button>
        </div>
      ) : (
        <>
          <div className="column">
            <Standings group={group} all={all} />
            {moves.length > 0 ? <Settling group={group} moves={moves} onShare={() => void share()} /> : (
              <section className="paper all-even">
                <div className="finish"><Jib mood="joy" /></div>
                <h2>همه صاف‌اند</h2>
                <div className="buttons">
                  {!group.done && <button type="button" className="main" onClick={() => void change<Group>([group, { done: true }]).then(() => say(`${group.name} کنار رفت`, { icon: 'check', undo: () => void change<Group>([group, { done: undefined }]) }), () => {})}>کنارش بگذار</button>}
                  <button type="button" className="plain" onClick={() => void share()}><Icon name="share" size={20} />فرستادنِ حساب</button>
                </div>
              </section>
            )}
          </div>
          <section className="block">
            <header className="block-head"><Title of="costs">خرج‌ها</Title><button type="button" className="link" onClick={add}>خرجِ تازه</button></header>
            <div className="receipt">{sortNewest(items).map((t) => <CostRow key={t.id} t={t} group={group} today={today} />)}</div>
          </section>
        </>
      )}
    </div>
  );
}

/** How much of this month's money went to others or came from them, so that the sum on the first page adds up. */
export const LentLine = ({ lent }: { lent: Rial }) => (lent === 0 ? null : (
  <button type="button" className="lent" onClick={() => go('accounts')} aria-label={`دُنگی: ${toman(Math.abs(lent))} تومان ${lent > 0 ? 'برای بقیه دادی' : 'از بقیه آمد'}`}>
    <Icon name="pizza" size={14} /><b>{short(Math.abs(lent))}</b> هم {lent > 0 ? 'برای بقیه دادی' : 'از بقیه آمد'}
  </button>
));
