import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { AccountSheet, AccountsPage } from './accounts.tsx';
import { BudgetPage, CategorySheet, LimitsSheet } from './budget.tsx';
import { EntrySheet, NameSheet } from './entry.tsx';
import { First, Lock, offer, OfferFace } from './gate.tsx';
import { greeting, Home } from './home.tsx';
import { Icon, Linger, Patch, useLeaving } from './parts.tsx';
import { Settings } from './settings.tsx';
import { Spending } from './spending.tsx';
import { boot, leaveSample, useStore, watch } from './store.ts';
import { openSheet, type Page, sheet, type SheetState, toast, type ToastState, useRoute } from './ui.ts';
import { update } from './update.ts';

const PAGES: Record<Page, () => React.JSX.Element> = { home: Home, spending: Spending, budget: BudgetPage, accounts: AccountsPage, settings: Settings };
const TABS: readonly { page: Page; name: string; icon: string }[] = [
  { page: 'home', name: 'خانه', icon: 'home' },
  { page: 'spending', name: 'دخل و خرج', icon: 'list' },
  { page: 'budget', name: 'بودجه', icon: 'chart' },
  { page: 'accounts', name: 'حساب‌ها', icon: 'wallet' },
  { page: 'settings', name: 'تنظیمات', icon: 'settings' },
];

const orderOf = (page: Page): number => TABS.findIndex((t) => t.page === page);

function Nav({ page }: { page: Page }) {
  const at = orderOf(page);
  return (
    <nav className="nav" aria-label="صفحه‌ها">
      <span className="brand"><img src="./icon.svg" alt="" width={44} height={44} />جیب</span>
      {/* The add button takes the middle place, so the tabs after it are one further. */}
      <span className="here" data-off={page === 'settings' || undefined} style={{ '--at': at < 2 ? at : at + 1 } as CSSProperties} aria-hidden="true"><i key={at} /></span>
      <button type="button" className="add" onClick={() => openSheet({ kind: 'entry' })}><Icon name="plus" size={26} /><span>ثبت</span></button>
      {TABS.map((t) => (
        <a key={t.page} href={`#/${t.page}`} className={`tab-${t.page}`} aria-current={t.page === page ? 'page' : undefined}><Icon name={t.icon} /><span>{t.name}</span></a>
      ))}
    </nav>
  );
}

function sheetOf(s: SheetState): React.JSX.Element {
  switch (s.kind) {
    case 'entry': return <EntrySheet id={s.id} day={s.day} />;
    case 'name': return <NameSheet />;
    case 'category': return <CategorySheet id={s.id} month={s.month} />;
    case 'account': return <AccountSheet id={s.id} />;
    case 'limits': return <LimitsSheet month={s.month} />;
  }
}

const Sheets = () => <Linger of={sheet.use()}>{sheetOf}</Linger>;

const STAYS_FOR = 4_500;
const UNDO_FOR = 7_000;

function Message({ of: t }: { of: ToastState }) {
  const leaving = useLeaving();
  return (
    <div className={t.warn ? 'toast warn' : 'toast'} data-leaving={leaving || undefined}>
      {t.icon && <span className="play"><Patch icon={t.icon} size={19} /></span>}
      <span>{t.text}</span>
      {t.undo && <button type="button" onClick={() => { t.undo!(); toast.set(null); }}>برگردان</button>}
      {t.undo && <i className="runs-out" style={{ animationDuration: `${UNDO_FOR}ms` }} aria-hidden="true" />}
    </div>
  );
}

function Toast() {
  const t = toast.use();
  const place = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!t) return;
    // Shown again each time, so that it also lies above a sheet that was opened before it.
    place.current?.hidePopover();
    place.current?.showPopover();
    const timer = setTimeout(() => toast.set(null), t.undo ? UNDO_FOR : STAYS_FOR);
    return () => clearTimeout(timer);
  }, [t]);
  return <div className="toast-place" role="status" popover="manual" ref={place}><Linger of={t}>{(shown) => <Message of={shown} />}</Linger></div>;
}

function Shell() {
  const { page } = useRoute();
  const sample = useStore((s) => s.sample);
  const fresh = update.use();
  const Current = PAGES[page];
  // Pages lie side by side in the order of the tabs, so a page comes in from the side its tab is on.
  const [way, setWay] = useState<{ page: Page; from: 'none' | 'before' | 'after' }>({ page, from: 'none' });
  if (way.page !== page) setWay({ page, from: orderOf(page) < orderOf(way.page) ? 'before' : 'after' });
  useEffect(() => () => { greeting.due = true; }, []);

  useEffect(() => {
    const quick = (e: KeyboardEvent): void => {
      if (e.ctrlKey || e.metaKey || e.altKey || sheet.get() || (e.target as HTMLElement).matches('input, textarea, select')) return;
      if (!/^[nN+د]$/.test(e.key) && e.code !== 'KeyN') return;
      e.preventDefault();
      openSheet({ kind: 'entry' });
    };
    addEventListener('keydown', quick);
    if (location.hash.includes('add')) openSheet({ kind: 'entry' });
    return () => removeEventListener('keydown', quick);
  }, []);

  return (
    <div className="shell">
      <Nav page={page} />
      <main className="main-area">
        {sample && <p className="strip"><span>این‌ها نمونه است.</span><button type="button" onClick={leaveSample}>با عددهای خودم شروع کن</button></p>}
        {fresh && <p className="strip"><span>نسخه‌ی تازه آماده است.</span><button type="button" onClick={fresh}>به‌روز کن</button></p>}
        <div key={page} className="scene" data-from={way.from}><Current /></div>
      </main>
      <Sheets />
      <Toast />
    </div>
  );
}

export function App() {
  const phase = useStore((s) => s.phase);
  const pass = offer.use();
  useEffect(() => {
    void boot();
    return watch();
  }, []);
  switch (phase) {
    case 'boot': return null;
    case 'first': return <First />;
    case 'locked': return <Lock />;
    case 'open': return pass ? <OfferFace pass={pass} /> : <Shell />;
    case 'failed': return (
      <main className="gate">
        <h1>حافظه‌ی این مرورگر باز نشد</h1>
        <p>اگر پنجره‌ی ناشناس باز است، ببندش و برنامه را در پنجره‌ی معمولی باز کن.</p>
        <button type="button" className="main wide" onClick={() => location.reload()}>دوباره امتحان کن</button>
      </main>
    );
  }
}
