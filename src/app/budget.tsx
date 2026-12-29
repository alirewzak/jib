import { type CSSProperties, useId, useState } from 'react';
import { fa } from '../core/digits.ts';
import { type BudgetRow, budgetOf, limitAt, spentBy, suggestLimits } from '../core/ledger.ts';
import { type Category, RESALE_ID } from '../core/model.ts';
import { inShort, type Rial, short, toman } from '../core/money.ts';
import { addMonths, type Month, monthName, monthOf } from '../core/shamsi.ts';
import { Lights, useGlow } from './glow.tsx';
import { hueOf } from './hues.ts';
import { Title } from './info.tsx';
import { Icon, MoneyInput, MonthSwitch, Patch, Thread } from './parts.tsx';
import { CATEGORY_ICONS, ICON_NAMES } from './shapes.ts';
import { Sheet, useChanged } from './sheet.tsx';
import { addCategory, change, useData, useStore } from './store.ts';
import { closeSheet, go, openSheet, say, useSave } from './ui.ts';

/** Round ends reach a little further than the line itself, so the line is that much shorter, in hundredths of the way around. */
const ENDS = 3.4;

/** What is left of a limit, as a ring around the picture: whole at the start of the month, and shorter with everything that is spent. */
function Ring({ share, icon }: { share: number | null; icon: string }) {
  const colours = useId();
  const long = (share ?? 0) * 100;
  return (
    <span className="ring" data-open={share === null || undefined}>
      <svg viewBox="0 0 80 80" aria-hidden="true"><circle cx="40" cy="40" r="35.5" /></svg>
      {long > 0 && (
        <svg className="ring-left" viewBox="0 0 80 80" aria-hidden="true">
          <defs><linearGradient id={colours} x1="1" y1="0" x2="0" y2="1"><stop /><stop offset="1" /></linearGradient></defs>
          <circle cx="40" cy="40" r="35.5" style={{ '--way': `url(#${colours})` } as CSSProperties} pathLength={100}
            {...(long < 100 ? { strokeDasharray: `${Math.max(0.1, long - ENDS)} 100`, strokeDashoffset: -ENDS / 2 } : {})} />
        </svg>
      )}
      <Patch icon={icon} size={22} />
    </span>
  );
}

function RingCell({ row: { category, spent, limit, left }, n, onOpen }: { row: BudgetRow; n: number; onOpen: () => void }) {
  const over = left !== null && left < 0;
  const [figure, about] = limit === null
    ? [spent ? short(spent) : '۰ تومان', category.id === RESALE_ID ? 'برای فروش' : 'بی‌سقف']
    : over ? [short(-left!), 'بیشتر از سقف'] : [left === 0 ? 'تمام' : short(left!), `از ${short(limit)}`];
  const said = limit === null ? `${figure} خرج شد، ${about}` : over ? `${figure} ${about}` : left === 0 ? `سقفش تمام شد، ${about}` : `${figure} مانده ${about}`;
  return (
    <button type="button" className={over ? 'ring-cell over' : 'ring-cell'} data-hue={over ? 'red' : hueOf(category.icon)} data-open={limit === null || undefined}
      style={{ '--n': n } as CSSProperties} aria-label={`${category.name}: ${said}`} onClick={onOpen}>
      <Ring share={limit === null ? null : over ? 1 : left! / (limit || 1)} icon={category.icon} />
      <span className="ring-name">{category.name}</span>
      <b>{figure}</b>
      <small>{about}</small>
    </button>
  );
}

const titleOf = (month: Month, current: Month, over: boolean): string => {
  const name = monthName(month);
  return over ? `بیشتر از سقفِ ${name}` : month < current ? `از سقفِ ${name} ماند` : month > current ? `سقفِ ${name}` : `تا آخرِ ${name} جا داری`;
};

/** How much room every category still has. The same card of light as on the first page, so it is known at once. */
export function BudgetPage() {
  const data = useData();
  const today = useStore((s) => s.today);
  const current = monthOf(today);
  const [month, setMonth] = useState<Month>(current);
  const { card, spot } = useGlow(false);
  const b = budgetOf(data.categories, data.txns, month, today);
  const last = addMonths(month, -1);
  // Only of a month that is over is it known what was spent in it.
  const canSuggest = month >= current && last < current && [...spentBy(data.txns, last).values()].some((v) => v > 0);
  const away = data.categories.filter((c) => c.hidden && !b.rows.some((r) => r.category.id === c.id));
  const over = (b.left ?? 0) < 0;
  const room = b.left === null ? null : inShort(Math.abs(b.left), Math.abs(b.left));

  return (
    <div className="page">
      <header className="page-head"><Title of="budget" as="h1">بودجه</Title><MonthSwitch month={month} last={addMonths(current, 1)} onChange={setMonth} /></header>
      <div className="where-to">
        <div {...card}>
          <Lights spot={spot} hues={[...b.rows].sort((x, y) => y.spent - x.spent).map((r) => hueOf(r.category.icon))} />
          <div className="glow-sum">
            {room && b.limit !== null ? (
              <>
                <h2>{titleOf(month, current, over)}</h2>
                <p aria-label={`${short(Math.abs(b.left!))} تومان`} role="text"><b>{room.number}</b> {room.unit} تومان</p>
                <Thread share={b.spent / (b.limit || 1)} over={over} mark={month === current ? b.elapsed : undefined} />
                <p>{short(b.spent)} از {short(b.limit)} تومان خرج شده</p>
              </>
            ) : (
              <>
                <h2>هنوز سقفی نگذاشته‌ای</h2>
                <p className="say">روی هر دسته بزن و بگو ماهی چقدر می‌خواهی برایش خرج کنی. لازم نیست برای همه بگذاری.</p>
              </>
            )}
          </div>
          <ul className="pane rings">
            {b.rows.map((r, n) => <li key={r.category.id}><RingCell row={r} n={n} onOpen={() => openSheet({ kind: 'category', id: r.category.id, month })} /></li>)}
          </ul>
        </div>
      </div>
      <div className="buttons">
        {canSuggest && <button type="button" className="plain" onClick={() => openSheet({ kind: 'limits', month })}>پیشنهاد از روی خرجِ {monthName(last)}</button>}
        <button type="button" className="plain" onClick={() => openSheet({ kind: 'category', month })}><Icon name="plus" size={20} />دسته‌ی تازه</button>
      </div>
      {away.length > 0 && (
        <details className="more"><summary>دسته‌های پنهان ({fa(away.length)})</summary><div className="receipt">{away.map((c) => (
          <button type="button" key={c.id} className="row" onClick={() => openSheet({ kind: 'category', id: c.id, month })}><Patch icon={c.icon} /><span className="row-main"><b>{c.name}</b></span></button>
        ))}</div></details>
      )}
    </div>
  );
}

export function CategorySheet({ id, month }: { id?: string | undefined; month: Month }) {
  const data = useData();
  const old = data.categories.find((c) => c.id === id);
  const [name, setName] = useState(old?.name ?? '');
  const [icon, setIcon] = useState(old?.icon ?? 'shapes');
  const [icons, setIcons] = useState(!old);
  const [essential, setEssential] = useState(old?.essential ?? false);
  const [hidden, setHidden] = useState(Boolean(old?.hidden));
  const before = old ? limitAt(old, month) : null;
  const [limit, setLimit] = useState<Rial | null>(before);
  const [asked, setAsked] = useState(false);
  const changed = useChanged(name.trim(), icon, essential, hidden, limit);
  const resale = id === RESALE_ID;

  /** A limit of its own that a later month has already. It goes on holding from then on. */
  const later = Object.keys(old?.limits ?? {}).filter((m) => m > month).sort()[0];
  const past = [1, 2, 3].map((n) => (old ? spentBy(data.txns, addMonths(month, -n)).get(old.id) ?? 0 : 0)).filter((v) => v > 0);
  const saving = useSave();
  const save = (): void => (name.trim() ? saving(write) : setAsked(true));
  const write = async (): Promise<void> => {
    const limits = limit === before ? old?.limits ?? {} : { ...old?.limits, [month]: limit };
    const fields = { name: name.trim(), icon, essential, limits };
    if (old) await change<Category>([old, { ...fields, hidden: hidden || undefined }]);
    else await addCategory(fields);
    say(old ? 'تغییر ذخیره شد' : `دسته‌ی ${fields.name} اضافه شد`);
  };

  return (
    <Sheet tall title={old?.name ?? 'دسته‌ی تازه'} about="category" onClose={closeSheet} unsaved={changed && (old ? 'change' : 'new')} foot={
      <>
        {old && <button type="button" className="plain" onClick={() => go('spending', `c=${old.id}&m=${month}`)}>خرج‌هایش</button>}
        <button type="button" className="main" onClick={save}>ذخیره</button>
      </>
    }>
      {resale
        ? <p className="soft">جنسی که می‌خری تا بفروشی این‌جا می‌آید. از پولت کم می‌شود، ولی خرجِ زندگی نیست و سقفِ ماه را پر نمی‌کند.</p>
        : <MoneyInput label={`سقفِ ماهانه، از ${monthName(month)} به بعد`} value={limit} onChange={setLimit} />}
      {!resale && later && old!.limits[later] !== limit && (
        <p className="hint">از {monthName(later)} به بعد {old!.limits[later] === null ? 'بدونِ سقف گذاشته‌ای' : `${toman(old!.limits[later]!)} تومان گذاشته‌ای`}؛ آن همان می‌ماند.</p>
      )}
      {past.length > 0 && <p className="soft">در {past.length > 1 ? `${fa(past.length)} ماهِ قبل به‌طورِ میانگین` : 'ماهِ قبل'} {short(past.reduce((a, v) => a + v, 0) / past.length)} تومان خرج شده.</p>}
      {limit !== null && <button type="button" className="link" onClick={() => setLimit(null)}>سقف نمی‌خواهم</button>}
      <label className="field"><span>اسم</span><input value={name} maxLength={30} onChange={(e) => setName(e.target.value)} /></label>
      {asked && !name.trim() && <p className="hint warn">برای دسته یک اسم بنویس.</p>}
      {icons ? (
        <div className="icons" role="group" aria-label="شکل">
          {CATEGORY_ICONS.map((i) => <button type="button" key={i} aria-label={ICON_NAMES[i]} aria-pressed={i === icon} onClick={() => setIcon(i)}><Patch icon={i} /></button>)}
        </div>
      ) : <button type="button" className="change-icon" onClick={() => setIcons(true)}><Patch icon={icon} />عوض کردنِ شکل</button>}
      {!resale && <label className="check"><input type="checkbox" checked={essential} onChange={(e) => setEssential(e.target.checked)} />
        <span>خرجِ لازم است<small>اگر پول کم آمد، اول سراغِ دسته‌های دلخواه می‌روم.</small></span></label>}
      {old && <label className="check"><input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} />
        <span>نشانش نده<small>خرج‌های قبلی‌اش می‌ماند. پایینِ صفحه‌ی بودجه پیدایش می‌کنی.</small></span></label>}
    </Sheet>
  );
}

/** Limits proposed from last month, all on one page, each one open to change. */
export function LimitsSheet({ month }: { month: Month }) {
  const data = useData();
  const last = addMonths(month, -1);
  const list = data.categories.filter((c) => !c.hidden && c.id !== RESALE_ID);
  const [values, setValues] = useState<ReadonlyMap<string, Rial | null>>(() => {
    const proposed = suggestLimits(spentBy(data.txns, last));
    return new Map(list.map((c) => [c.id, proposed.get(c.id) ?? limitAt(c, month)]));
  });
  const changed = useChanged(...values);
  const total = [...values.values()].reduce<number>((a, v) => a + (v ?? 0), 0);
  const saving = useSave();
  const write = async (): Promise<void> => {
    const patches = list
      .filter((c) => values.get(c.id) !== limitAt(c, month))
      .map((c): [Category, Partial<Category>] => [c, { limits: { ...c.limits, [month]: values.get(c.id) ?? null } }]);
    await change<Category>(...patches);
    say('سقف‌ها گذاشته شد');
  };
  return (
    <Sheet tall title={`سقفِ ${monthName(month)}`} about="limits" onClose={closeSheet} unsaved={changed && 'change'} foot={
      <><span className="foot-sum">جمع: {short(total)} تومان</span><button type="button" className="main" onClick={() => saving(write)}>همین‌ها خوب است</button></>
    }>
      <p className="soft">از روی خرجِ {monthName(last)}، کمی رو به بالا گرد شده. جای خالی یعنی بدونِ سقف.</p>
      <div className="compact">
        {list.map((c) => <MoneyInput key={c.id} label={c.name} value={values.get(c.id) ?? null} onChange={(v) => setValues(new Map(values).set(c.id, v))} />)}
      </div>
    </Sheet>
  );
}
