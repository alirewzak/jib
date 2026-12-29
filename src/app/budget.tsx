import { type CSSProperties, useState } from 'react';
import { fa } from '../core/digits.ts';
import { type BudgetRow, budgetOf, limitAt, spentBy, suggestLimits } from '../core/ledger.ts';
import { type Category, RESALE_ID } from '../core/model.ts';
import { type Rial, short } from '../core/money.ts';
import { addMonths, type Month, monthName, monthOf } from '../core/shamsi.ts';
import { hueOf } from './hues.ts';
import { Title } from './info.tsx';
import { Icon, Money, MoneyInput, MonthSwitch, Patch, Thread } from './parts.tsx';
import { CATEGORY_ICONS } from './shapes.ts';
import { Sheet } from './sheet.tsx';
import { addCategory, change, useData, useStore } from './store.ts';
import { closeSheet, go, openSheet, say, useSave } from './ui.ts';

/** A small pocket for one category. The note in it sinks while the limit is being spent. */
function Purselet({ row: { category, spent, limit, left }, onOpen }: { row: BudgetRow; onOpen: () => void }) {
  const over = left !== null && left < 0;
  const note = limit ? Math.max(0, left!) / limit : 0;
  const [figure, about] = limit === null
    ? [short(spent), category.id === RESALE_ID ? 'سقف نمی‌خواهد' : 'خرج شد، بی‌سقف']
    : over ? [short(-left!), 'بیشتر از سقف'] : left === 0 ? ['تمام', `سقف ${short(limit)}`] : [short(left!), `مانده از ${short(limit)}`];
  return (
    <button type="button" className={over ? 'purselet over' : 'purselet'} data-hue={hueOf(category.icon)} data-open={limit === null || undefined}
      style={{ '--full': note } as CSSProperties} onClick={onOpen}>
      <span className="paper-note" aria-hidden="true" />
      <span className="purselet-in">
        <Patch icon={category.icon} />
        <span className="purselet-name">{category.name}</span>
        <b>{figure}</b>
        <small>{about}</small>
      </span>
    </button>
  );
}

export function BudgetPage() {
  const data = useData();
  const today = useStore((s) => s.today);
  const current = monthOf(today);
  const [month, setMonth] = useState<Month>(current);
  const b = budgetOf(data.categories, data.txns, month, today);
  const mark = month === current ? b.elapsed : undefined;
  const last = addMonths(month, -1);
  const canSuggest = month >= current && [...spentBy(data.txns, last).values()].some((v) => v > 0);

  return (
    <div className="page">
      <header className="page-head"><Title of="budget" as="h1">بودجه</Title><MonthSwitch month={month} last={addMonths(current, 1)} onChange={setMonth} /></header>
      {b.limit !== null && b.left !== null ? (
        <section className="paper room">
          <p className="middle"><Money rial={Math.abs(b.left)} /> <small>{b.left < 0 ? 'تومان بیشتر از سقف' : 'تومان جا داری'}</small></p>
          <Thread share={b.spent / b.limit} over={b.left < 0} mark={mark} />
          <p className="soft">{short(b.spent)} از {short(b.limit)} تومان خرج شده.</p>
        </section>
      ) : <p className="say">روی هر دسته بزن و بگو ماهی چقدر می‌خواهی برایش خرج کنی. لازم نیست برای همه بگذاری.</p>}

      <ul className="purselets">
        {b.rows.map((r) => <li key={r.category.id}><Purselet row={r} onOpen={() => openSheet({ kind: 'category', id: r.category.id, month })} /></li>)}
      </ul>
      <div className="buttons">
        {canSuggest && <button type="button" className="plain" onClick={() => openSheet({ kind: 'limits', month })}>پیشنهاد از روی خرجِ {monthName(last)}</button>}
        <button type="button" className="plain" onClick={() => openSheet({ kind: 'category', month })}><Icon name="plus" size={19} />دسته‌ی تازه</button>
      </div>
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
  const resale = id === RESALE_ID;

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
    <Sheet tall title={old?.name ?? 'دسته‌ی تازه'} about="category" onClose={closeSheet} foot={
      <>
        {old && <button type="button" className="plain" onClick={() => go('spending', `c=${old.id}&m=${month}`)}>خرج‌هایش</button>}
        <button type="button" className="main" onClick={save}>ذخیره</button>
      </>
    }>
      {resale
        ? <p className="soft">جنسی که می‌خری تا بفروشی این‌جا می‌آید. از پولت کم می‌شود، ولی خرجِ زندگی نیست و سقفِ ماه را پر نمی‌کند.</p>
        : <MoneyInput label={`سقفِ ماهانه، از ${monthName(month)} به بعد`} value={limit} onChange={setLimit} />}
      {past.length > 0 && <p className="soft">در {past.length > 1 ? `${fa(past.length)} ماهِ قبل به‌طورِ میانگین` : 'ماهِ قبل'} {short(past.reduce((a, v) => a + v, 0) / past.length)} تومان خرج شده.</p>}
      {limit !== null && <button type="button" className="link" onClick={() => setLimit(null)}>سقف نمی‌خواهم</button>}
      <label className="field"><span>اسم</span><input value={name} maxLength={30} onChange={(e) => setName(e.target.value)} /></label>
      {asked && !name.trim() && <p className="hint warn">برای دسته یک اسم بنویس.</p>}
      {icons ? (
        <div className="icons" role="group" aria-label="شکل">
          {CATEGORY_ICONS.map((i) => <button type="button" key={i} aria-label={i} aria-pressed={i === icon} onClick={() => setIcon(i)}><Patch icon={i} /></button>)}
        </div>
      ) : <button type="button" className="change-icon" onClick={() => setIcons(true)}><Patch icon={icon} />عوض کردنِ شکل</button>}
      {!resale && <label className="check"><input type="checkbox" checked={essential} onChange={(e) => setEssential(e.target.checked)} />
        <span>خرجِ لازم است<small>اگر پول کم آمد، اول سراغِ دسته‌های دلخواه می‌روم.</small></span></label>}
      {old && <label className="check"><input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} />
        <span>نشانش نده<small>خرج‌های قبلی‌اش می‌ماند.</small></span></label>}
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
    <Sheet tall title={`سقفِ ${monthName(month)}`} about="limits" onClose={closeSheet} foot={
      <><span className="foot-sum">جمع: {short(total)} تومان</span><button type="button" className="main" onClick={() => saving(write)}>همین‌ها خوب است</button></>
    }>
      <p className="soft">از روی خرجِ {monthName(last)}، کمی رو به بالا گرد شده. جای خالی یعنی بدونِ سقف.</p>
      <div className="compact">
        {list.map((c) => <MoneyInput key={c.id} label={c.name} value={values.get(c.id) ?? null} onChange={(v) => setValues(new Map(values).set(c.id, v))} />)}
      </div>
    </Sheet>
  );
}
