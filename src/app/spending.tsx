import { useMemo, useState } from 'react';
import { fa, plain } from '../core/digits.ts';
import { byDay, incomeBy, monthSum, newestDays, sortNewest, tradeOf } from '../core/ledger.ts';
import { RESALE_ID, SOURCES, type Txn } from '../core/model.ts';
import { short, toman } from '../core/money.ts';
import { type Day, dayLabel, monthLabel, type Month, monthOf } from '../core/shamsi.ts';
import { hueOf } from './hues.ts';
import { Title } from './info.tsx';
import { EmptyPocket } from './mascot.tsx';
import { describe, Icon, Kinds, MonthGrid, MonthSwitch, nameOf, Patch, Thread, TxnRow, worthOf } from './parts.tsx';
import { useWide } from './platform.ts';
import { type Data, useData, useStore } from './store.ts';
import { go, openSheet, useRoute } from './ui.ts';

type View = 'list' | 'calendar';
const VIEWS: readonly (readonly [View, string])[] = [['list', 'فهرست'], ['calendar', 'تقویم']];

function Days({ txns, data, today }: { txns: Txn[]; data: Data; today: Day }) {
  const groups = new Map<Day, Txn[]>();
  for (const t of sortNewest(txns)) groups.set(t.day, [...(groups.get(t.day) ?? []), t]);
  return [...groups].map(([day, list]) => {
    const out = byDay(list, monthOf(day)).get(day)!.out;
    return (
      <section key={day} className="receipt">
        <header><h2>{dayLabel(day, today)}</h2>{out > 0 && <span>{short(out)} تومان خرج</span>}</header>
        {list.map((t) => <TxnRow key={t.id} txn={t} data={data} />)}
      </section>
    );
  });
}

function Calendar({ month, txns, picked, onPick, today }: { month: Month; txns: Txn[]; picked: Day | null; onPick: (day: Day) => void; today: Day }) {
  const days = byDay(txns, month);
  const most = Math.max(1, ...[...days.values()].map((d) => d.out));
  return (
    <div className="paper">
      <MonthGrid month={month} render={(day, date) => {
        const d = days.get(day);
        const out = d?.out ?? 0;
        const label = `${dayLabel(day, today)}${out > 0 ? `، ${short(out)} تومان خرج` : ''}${d?.in ? `، ${short(d.in)} تومان آمد` : ''}`;
        return (
          <button type="button" key={day} className={day === today ? 'cell today' : 'cell'} aria-pressed={picked === day} aria-label={label}
            data-heat={out > 0 ? Math.ceil(Math.sqrt(out / most) * 4) : 0} disabled={day > today} onClick={() => onPick(day)}>
            <b>{fa(date)}</b>
            <small>{out > 0 ? fa(Math.round(out / 10_000).toLocaleString('en-US')).replaceAll(',', '٬') : ''}</small>
            {d?.in ? <i aria-hidden="true" /> : null}
          </button>
        );
      }} />
      <p className="soft tiny">خرجِ هر روز به هزار تومان. نقطه‌ی سبز یعنی آن روز پول آمده.</p>
    </div>
  );
}

/** Buying and selling over all months, in one sentence. */
function tradeText(txns: readonly Txn[]): string | null {
  const { bought, sold } = tradeOf(txns);
  if (bought <= 0) return null;
  const gap = sold - bought;
  return `روی هم ${short(bought)} خریدی و ${short(sold)} فروختی؛ ${gap === 0 ? 'سر به سر' : gap > 0 ? `${short(gap)} سود` : `${short(-gap)} هنوز برنگشته`}.`;
}

function WhereFrom({ txns, month }: { txns: readonly Txn[]; month: Month }) {
  const rows = [...incomeBy(txns, month)].sort((a, b) => b[1] - a[1]);
  if (!rows.length) return null;
  return (
    <ul className="where paper">
      {rows.map(([id, amount]) => {
        const source = SOURCES.find((s) => s.id === id);
        const icon = source?.icon ?? 'clock';
        const trade = id === 'sale' ? tradeText(txns) : null;
        return (
          <li key={id}>
            <Patch icon={icon} />
            <span className="where-name">{source?.name ?? 'هنوز نگفته‌ای از کجا'}</span>
            <span className="where-sum">{short(amount)}</span>
            <Thread share={amount / rows[0]![1]} hue={hueOf(icon)} />
            {trade && <small>{trade}</small>}
          </li>
        );
      })}
    </ul>
  );
}

/** So much of what was found is shown at once. A year of items would keep a phone busy for seconds, with every letter. */
const AT_ONCE = 60;
/** Amounts are found with and without what stands between their digits. */
const bare = (text: string): string => plain(text).replace(/(?<=\d)[٬,](?=\d)/g, '');

export function Spending() {
  const data = useData();
  const today = useStore((s) => s.today);
  const { query } = useRoute();
  const [month, setMonth] = useState<Month>(query.get('m') ?? monthOf(today));
  const [view, setView] = useState<View>('list');
  const [search, setSearch] = useState('');
  const [most, setMost] = useState(AT_ONCE);
  const [finding, setFinding] = useState(false);
  const [picked, setPicked] = useState<Day | null>(null);
  const category = query.get('c');
  const onlyIn = query.get('k') === 'in';
  const wide = useWide();

  const words = bare(search).split(' ').filter(Boolean);
  const own = data.txns.filter((t) => (onlyIn ? t.kind === 'in' && t.source !== 'refund' && !t.shared : !category || t.categoryId === category));
  const searching = words.length > 0;
  /** Everything that is said about each item, once for a whole search. */
  const texts = useMemo(() => new Map((searching ? data.txns : []).map((t) => {
    const { title, sub } = describe(t, data);
    return [t, bare(`${title} ${sub} ${toman(worthOf(t))} ${toman(t.amount)}`)];
  })), [data, searching]);
  // Nothing is left out, whatever the page was opened for: the field says that it looks everywhere.
  const found = searching ? sortNewest(data.txns.filter((t) => words.every((w) => texts.get(t)!.includes(w)))) : [];
  const look = (text: string): void => {
    setSearch(text);
    setMost(AT_ONCE);
  };
  const inMonth = own.filter((t) => monthOf(t.day) === month);
  // A search looks at every month, because the user rarely remembers which one it was.
  const calendar = !onlyIn && (wide || (view === 'calendar' && !words.length));
  const shown = words.length ? newestDays(found, most) : picked && calendar ? inMonth.filter((t) => t.day === picked) : inMonth;
  const total = monthSum(own, month);
  const about = onlyIn ? `${short(total.in)} تومان در ${monthLabel(month)} آمد.` : `${short(total.out)} تومان در ${monthLabel(month)} خرج شد.`;
  const trade = category === RESALE_ID ? tradeText(data.txns) : null;

  return (
    <div className="page">
      <header className="page-head">
        <Title of="spending" as="h1">تراکنش‌ها</Title>
        <MonthSwitch month={month} last={monthOf(today)} onChange={(m) => { setMonth(m); setPicked(null); }} />
      </header>
      <div className="with-calendar">
        <div className="column">
          {!onlyIn && (
            <div className="tools">
              {finding || wide ? (
                <label className="search"><Icon name="search" size={20} /><input type="search" autoFocus={finding} aria-label="جست‌وجو" placeholder="جست‌وجو در همه‌ی ماه‌ها" value={search} onChange={(e) => look(e.target.value)} /></label>
              ) : <Kinds label="نما" value={view} of={VIEWS} onPick={setView} />}
              {!wide && (
                <button type="button" className="round" aria-label={finding ? 'بستنِ جست‌وجو' : 'جست‌وجو'} onClick={() => { setFinding(!finding); look(''); }}><Icon name={finding ? 'x' : 'search'} /></button>
              )}
            </div>
          )}
          {(category || onlyIn) && !words.length && (
            <section className="only paper">
              <Patch icon={onlyIn ? 'arrow-down' : data.categories.find((c) => c.id === category)?.icon ?? 'shapes'} size={22} />
              <div><h2>{onlyIn ? 'پول‌هایی که آمد' : nameOf(data.categories, category!)}</h2><p>{about}</p>{trade && <p className="soft">{trade}</p>}</div>
              <button type="button" className="round" aria-label="دیدنِ همه" onClick={() => go('spending')}><Icon name="x" size={20} /></button>
            </section>
          )}
          {!category && !onlyIn && !words.length && (
            <div className="flow">
              <p className="went"><span><Icon name="arrow-up" size={14} />خرج شد</span><b>{short(total.out)}</b></p>
              <button type="button" className="came" onClick={() => go('spending', 'k=in')}><span><Icon name="arrow-down" size={14} />آمد</span><b>{short(total.in)}</b></button>
            </div>
          )}
          {onlyIn && !words.length && <WhereFrom txns={data.txns} month={month} />}
          {calendar && <Calendar month={month} txns={own} picked={picked} today={today} onPick={(d) => { setPicked(d === picked ? null : d); look(''); }} />}
        </div>
        <div className="days">
          {shown.length ? <Days txns={shown} data={data} today={today} /> : (
            <div className="empty">
              <EmptyPocket />
              <p>{words.length ? 'چیزی با این کلمه‌ها پیدا نشد.' : calendar && picked ? 'این روز چیزی ننوشته‌ای.' : onlyIn ? 'در این ماه پولی نیامده.' : 'در این ماه چیزی ننوشته‌ای.'}</p>
              {calendar && picked && !words.length && <button type="button" className="main" onClick={() => openSheet({ kind: 'entry', day: picked })}>ثبت برای این روز</button>}
            </div>
          )}
          {found.length > shown.length && <button type="button" className="plain wide" onClick={() => setMost(most + 2 * AT_ONCE)}>{fa(found.length - shown.length)} موردِ قدیمی‌تر را هم نشان بده</button>}
        </div>
      </div>
    </div>
  );
}
