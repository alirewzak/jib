import { useEffect, useRef, useState } from 'react';
import { fa } from '../core/digits.ts';
import { type Budget, budgetOf, coveredMonths, limitAt, monthSum, pocketOf, sameTimeLastMonth, sortNewest, spentBy, TOO_FAST, unnamed } from '../core/ledger.ts';
import { RESALE_ID } from '../core/model.ts';
import { type Rial, short, toman } from '../core/money.ts';
import { addMonths, type Day, type Month, monthName, monthOf, shortDay, weekdayName } from '../core/shamsi.ts';
import { GroupsBox, LentLine } from './group.tsx';
import { Title } from './info.tsx';
import { Jib } from './mascot.tsx';
import { useRunning } from './motion.ts';
import { Icon, Level, Money, Patch, Secret, Thread, TxnRow } from './parts.tsx';
import { Where } from './where.tsx';
import { Gaps, SmsBox } from './sms.tsx';
import { type Data, toggleVeil, useData, useStore } from './store.ts';
import { go, moved, openSheet } from './ui.ts';

const DAY = 86_400_000;

/** The pocket greets once each time the app is opened, not on every visit to this page. */
export const greeting = { due: true };

/** What the user has now, on the belly of the pocket. Money that has just moved is seen going in or out. */
function Purse({ now, full, sorry }: { now: Rial; full: number; sorry: boolean }) {
  const veil = useStore((s) => s.prefs.veil);
  const [greet] = useState(() => greeting.due);
  useEffect(() => { greeting.due = false; }, []);
  const money = useRef<HTMLElement>(null);
  useRunning(money, now, greet ? 0 : now, toman);
  const last = moved.use();
  const [first] = useState(last);
  const [seen, setSeen] = useState(last);
  const news = last === seen ? null : last;
  const size = String(Math.abs(now)).length;
  useEffect(() => {
    if (!news) return;
    const timer = setTimeout(() => setSeen(news), 2_200);
    return () => clearTimeout(timer);
  }, [news]);

  return (
    <div className="purse">
      <Jib mood={veil ? 'shut' : news?.way === 'in' ? 'joy' : sorry ? 'sorry' : 'glad'} full={full} greet={greet && last === first} act={news?.way}>
        <button type="button" className="have" onClick={() => go('accounts')} aria-label={veil ? 'موجودی پنهان است، دیدنِ حساب‌ها' : `الان ${toman(now)} تومان داری، دیدنِ حساب‌ها`}>
          <strong style={{ fontSize: `${Math.min(2.75, 33 / size)}rem` }}><Secret><bdi dir="ltr" className="num" ref={money}>{toman(now)}</bdi></Secret></strong>
          <span>تومان الان داری</span>
        </button>
      </Jib>
      <button type="button" className="face-tap" aria-label={veil ? 'نشان دادنِ موجودی' : 'پنهان کردنِ موجودی'} aria-pressed={veil} onClick={toggleVeil} />
      {news && (
        <span key={news.key} className={`fly ${news.way}`} aria-hidden="true">
          <span className="coin play"><Patch icon={news.icon} /></span>
          {!veil && <b><bdi dir="ltr">{news.way === 'in' ? '+' : '−'}</bdi>{short(news.amount)}</b>}
        </span>
      )}
    </div>
  );
}

function Room({ budget, month }: { budget: Budget; month: Month }) {
  const { left, limit, spent, perDay, lead, elapsed } = budget;
  if (limit === null || left === null) return null;
  return (
    <section className="paper room">
      <Title of="room">تا آخرِ {monthName(month)}</Title>
      {left > 0 && perDay ? <p className="middle">روزی {short(perDay)} <small>تومان جا داری</small></p> : null}
      <Thread share={spent / limit} over={left < 0} mark={elapsed} />
      <p className={left < 0 ? 'say warn' : 'say'}>
        {left < 0 ? `خرجِ این ماه ${short(-left)} تومان از سقفش بیشتر شده.` : left === 0 ? 'به سقفِ این ماه رسیده‌ای.' : <><Money rial={left} /> تومان از سقفِ {short(limit)} مانده.</>}
      </p>
      {lead !== null && (
        <p className="with-level soft tiny"><Level lead={lead} />{lead > TOO_FAST ? 'خرجت از روزهای ماه جلو زده' : lead < -TOO_FAST ? 'آرام‌تر از روزهای ماه خرج کرده‌ای' : 'خرجت با روزهای ماه جور است'}</p>
      )}
    </section>
  );
}

function Compare({ data, today }: { data: Data; today: Day }) {
  const c = sameTimeLastMonth(data.txns, today);
  if (!c || !c.then) return null;
  const gap = c.now - c.then;
  const last = `همین موقعِ ${monthName(addMonths(monthOf(today), -1))}`;
  return <p>{Math.abs(gap) < c.then * 0.05 ? `تقریباً به اندازه‌ی ${last}` : `${short(Math.abs(gap))} تومان ${gap < 0 ? 'کمتر' : 'بیشتر'} از ${last}`}</p>;
}

function Lasts({ data, budget, now, month }: { data: Data; budget: Budget; now: number; month: Month }) {
  if (budget.left === null) return null;
  const need = (m: Month): number => data.categories.reduce((sum, c) => sum + (c.hidden ? 0 : limitAt(c, m) ?? 0), 0);
  const { months, until } = coveredMonths(now, Math.max(0, budget.left), month, need);
  return (
    <section className="block">
      <Title of="lasts">{until ? `با این پول تا آخرِ ${monthName(until)} می‌رسی` : 'این پول به آخرِ ماه نمی‌رسد'}</Title>
      <ol className="lasts">
        {months.slice(0, 7).map((m) => {
          const share = m.need ? m.have / m.need : 1;
          return <li key={m.month}><span className={share >= 1 ? 'button-hole done' : 'button-hole'}>{share >= 1 && <Icon name="check" size={16} />}</span><small>{monthName(m.month)}</small></li>;
        })}
      </ol>
      <p className="soft tiny">با سقف‌هایی که گذاشته‌ای و بدونِ پولِ تازه.</p>
    </section>
  );
}

function Limits({ data, month }: { data: Data; month: Month }) {
  const last = addMonths(month, -1);
  if (monthSum(data.txns, last).out > 0) {
    return (
      <section className="paper room">
        <Title of="limit">برای هر دسته یک سقف بگذاریم؟</Title>
        <p>از روی خرجِ {monthName(last)} برای هر کدام یک عدد پیشنهاد می‌دهم؛ هر کدام را خواستی عوض کن.</p>
        <button type="button" className="main" onClick={() => openSheet({ kind: 'limits', month })}>پیشنهادها را ببینم</button>
      </section>
    );
  }
  return (
    <section className="paper room">
      <Title of="limit">این ماه فقط بنویس</Title>
      <p>اولِ {monthName(addMonths(month, 1))} از روی خرج‌های خودت برای هر دسته سقف پیشنهاد می‌دهم.</p>
      <button type="button" className="link" onClick={() => go('budget')}>خودم الان سقف می‌گذارم</button>
    </section>
  );
}

export function Home() {
  const data = useData();
  const { today, broken, sample, prefs } = useStore((s) => s);
  const [greet] = useState(() => greeting.due);
  const fresh = moved.use();
  const old = useRef(new Set(data.txns.map((t) => t.id)));
  const month = monthOf(today);
  const pocket = pocketOf(data.accounts, data.txns, month);
  const budget = budgetOf(data.categories, data.txns, month, today);
  const nameless = unnamed(data.txns);
  const recent = sortNewest(data.txns).slice(0, 5);
  const firstSaved = Math.min(...data.txns.map((t) => t.createdAt));
  const sinceBackup = Math.floor((Date.now() - (prefs.lastBackup ?? firstSaved)) / DAY);
  const had = pocket.before + pocket.in;
  const spent = spentBy(data.txns, month);
  const resale = spent.get(RESALE_ID) ?? 0;
  // In the first month the sum starts from the day the app was started, unless older days were filled in too.
  const opened = data.accounts.map((a) => a.openedAt).sort()[0] ?? '';
  const fromStart = monthOf(opened) === month && !data.txns.some((t) => monthOf(t.day) === month && (t.early || `${t.day} ${t.time}` < opened));

  return (
    <div className="home" data-greet={greet || undefined}>
      <header className="home-head">
        <Title of="home" as="h1">{weekdayName(today)}، {shortDay(today, today)}</Title>
        <span>
          <button type="button" className="round" aria-label="پنهان کردنِ موجودی از چشمِ دیگران" aria-pressed={prefs.veil} onClick={toggleVeil}><Icon name={prefs.veil ? 'eye-off' : 'eye'} /></button>
          <button type="button" className="round only-phone" aria-label="تنظیمات" onClick={() => go('settings')}><Icon name="settings" /></button>
        </span>
      </header>

      <div className="home-a">
        <Purse now={pocket.now} full={had > 0 ? Math.min(1, Math.max(0, pocket.now / had)) : 0} sorry={budget.left !== null && budget.left < 0} />
        <div className="sum paper">
          <p><span>{fromStart ? 'موقعِ شروع داشتی' : `اولِ ${monthName(month)} داشتی`}</span><b><Secret>{short(pocket.before)}</Secret></b></p>
          <button type="button" className="came" onClick={() => go('spending', 'k=in')}><span><Icon name="arrow-down" size={15} />آمد</span><b><Secret>{short(pocket.in)}</Secret></b></button>
          <button type="button" className="went" onClick={() => go('spending')}><span><Icon name="arrow-up" size={15} />خرج شد</span><b>{short(pocket.out)}</b>{resale > 0 && <small>{short(resale)} برای فروش</small>}</button>
          <LentLine lent={pocket.lent} />
        </div>
        <SmsBox />
        {broken > 0 && <p className="notice warn"><Icon name="warn" />{fa(broken)} مورد از داده باز نشد. آخرین پشتیبان را از تنظیمات برگردان.</p>}
        {nameless.length > 0 && (
          <button type="button" className="notice" onClick={() => openSheet({ kind: 'name' })}>
            <Patch icon="ask" /><span>{fa(nameless.length)} مورد هنوز اسم ندارد</span><b>اسم بگذار</b>
          </button>
        )}
        <Gaps />
        {!sample && data.txns.length >= 10 && sinceBackup >= 7 && (
          <button type="button" className="notice" onClick={() => go('settings')}>
            <Patch icon="save" /><span>{prefs.lastBackup ? `آخرین پشتیبان مالِ ${fa(sinceBackup)} روز پیش است` : 'هنوز پشتیبان نگرفته‌ای'}</span><b>بگیر</b>
          </button>
        )}
        {budget.limit === null ? <Limits data={data} month={month} /> : <Room budget={budget} month={month} />}
        <GroupsBox />
      </div>

      <div className="home-b">
        {pocket.out > 0 && (
          <section className="block">
            <header className="block-head"><Title of="where">این ماه کجا خرج شد</Title><button type="button" className="link" onClick={() => go('budget')}>بودجه</button></header>
            <Where budget={budget} nameless={spent.get('') ?? 0} month={month} greet={greet}>
              <Compare data={data} today={today} />
              {resale > 0 && <p>جدا از {short(resale)} خرید برای فروش</p>}
            </Where>
          </section>
        )}
        <section className="block">
          <header className="block-head"><Title of="latest">آخرین‌ها</Title>{recent.length > 0 && <button type="button" className="link" onClick={() => go('spending')}>همه</button>}</header>
          {recent.length ? (
            <div className="receipt">{recent.map((t) => <TxnRow key={t.id} txn={t} data={data} today={today} fresh={fresh !== null && !old.current.has(t.id)} />)}</div>
          ) : (
            <div className="empty">
              <p>اولین خرجت را بنویس: مبلغ را بزن و بگو برای چی بود. همین.</p>
              <button type="button" className="main" onClick={() => openSheet({ kind: 'entry' })}>ثبتِ اولین خرج</button>
            </div>
          )}
        </section>
        <Lasts data={data} budget={budget} now={pocket.now} month={month} />
      </div>
    </div>
  );
}

