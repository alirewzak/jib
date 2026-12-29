import { useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { AccountSheet, AccountsPage } from './accounts.tsx';
import { BudgetPage, CategorySheet, LimitsSheet } from './budget.tsx';
import { CostSheet, GroupSheet } from './cost.tsx';
import { EntrySheet, NameSheet } from './entry.tsx';
import { First, Lock, offer, OfferFace } from './gate.tsx';
import { GroupPage } from './group.tsx';
import { GuideSheet } from './guide.tsx';
import { greeting, Home } from './home.tsx';
import { Linger, useStay } from './linger.tsx';
import { comeIn, goAway } from './motion.ts';
import { Nav } from './nav.tsx';
import { BrokenApp, BrokenPage, BrokenSheet, Net } from './net.tsx';
import { NoteSheet } from './note.tsx';
import { forgetNotes, readNotes } from './notes.ts';
import { Patch } from './parts.tsx';
import { Settings } from './settings.tsx';
import { FeedSheet, JoinedSheet, SmsSheet } from './sms.tsx';
import { Spending } from './spending.tsx';
import { boot, leaveSample, useStore, watch } from './store.ts';
import { kept, noting, openAsked, openNew, type Page, sheet, type SheetState, toast, type ToastState, useRoute } from './ui.ts';
import { update } from './update.ts';

const PAGES: Record<Page, () => React.JSX.Element> = { home: Home, spending: Spending, budget: BudgetPage, accounts: AccountsPage, settings: Settings, group: GroupPage };

function sheetOf(s: SheetState): React.JSX.Element {
  switch (s.kind) {
    case 'entry': return <EntrySheet id={s.id} day={s.day} />;
    case 'name': return <NameSheet first={s.first} />;
    case 'category': return <CategorySheet id={s.id} month={s.month} />;
    case 'account': return <AccountSheet id={s.id} told={s.told} />;
    case 'limits': return <LimitsSheet month={s.month} />;
    case 'sms': return <SmsSheet />;
    case 'joined': return <JoinedSheet id={s.id} first={s.first} />;
    case 'feed': return <FeedSheet id={s.id} />;
    case 'guide': return <GuideSheet of={s.word} />;
    case 'group': return <GroupSheet id={s.id} cost={s.cost} />;
    case 'cost': return <CostSheet group={s.group} id={s.id} draft={s.draft} naming={s.naming} />;
  }
}

const Sheets = () => <Linger of={sheet.use()} kept={kept.use()}>{(s) => <Net instead={() => <BrokenSheet which="sheet" place={s.kind} />}>{sheetOf(s)}</Net>}</Linger>;
/** Above whatever sheet is open. */
const Notes = () => <Linger of={noting.use()} kept={kept.use()}>{(start) => <Net instead={() => <BrokenSheet which="note" />}><NoteSheet {...start} /></Net>}</Linger>;
/** By then the page has come to rest. */
const NOTES_AFTER = 1_500;

const STAYS_FOR = 4_500;
const UNDO_FOR = 7_000;

function Message({ of: t }: { of: ToastState }) {
  const { leaving, gone } = useStay();
  const ref = useRef<HTMLDivElement>(null);
  // Grows out of the bar at the bottom like a drop, and sinks back into it.
  useLayoutEffect(() => void comeIn(ref.current!, { transform: ['translateY(70px) scale(.5, .7)', 'none'], opacity: [0, 1] }, 420), []);
  useLayoutEffect(() => {
    if (leaving) goAway(ref.current!, { transform: ['none', 'translateY(60px) scale(.8)'], opacity: [1, 0] }, 220).finished.then(gone, () => {});
  }, [leaving, gone]);
  return (
    <div ref={ref} className={t.warn ? 'toast warn' : 'toast'} data-leaving={leaving || undefined} onClick={() => toast.set(null)}>
      {t.icon && <span className="play"><Patch icon={t.icon} size={20} /></span>}
      <span>{t.text}</span>
      {t.undo && <button type="button" onClick={t.undo}>{t.way ?? 'برگردان'}</button>}
      {t.undo && <i className="runs-out" style={{ animationDuration: `${UNDO_FOR}ms` }} aria-hidden="true" />}
    </div>
  );
}

/** Beside the page and not in it, so that it also lies above an open sheet and can be used there. */
function Toast() {
  const t = toast.use();
  useEffect(() => {
    if (!t) return;
    const timer = setTimeout(() => toast.set(null), t.undo ? UNDO_FOR : STAYS_FOR);
    return () => clearTimeout(timer);
  }, [t]);
  return createPortal(<div className="toast-place" role="status"><Linger of={t}>{(shown) => <Message of={shown} />}</Linger></div>, document.body);
}

function Shell() {
  const { page, query } = useRoute();
  const sample = useStore((s) => s.sample);
  const fresh = update.use();
  const Current = PAGES[page];
  useEffect(() => () => { greeting.due = true; }, []);
  useEffect(() => {
    const timer = setTimeout(() => void readNotes().catch(() => { /* nothing to show then */ }), NOTES_AFTER);
    return () => {
      clearTimeout(timer);
      forgetNotes();
    };
  }, []);

  useEffect(() => {
    const quick = (e: KeyboardEvent): void => {
      if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]:not([data-leaving])') || (e.target as HTMLElement).matches('input, textarea, select')) return;
      if (!/^[nN+د]$/.test(e.key) && e.code !== 'KeyN') return;
      e.preventDefault();
      openNew();
    };
    addEventListener('keydown', quick);
    openAsked();
    return () => removeEventListener('keydown', quick);
  }, []);

  return (
    <div className="shell">
      <Nav page={page} filtered={query.size > 0} />
      <main className="main-area">
        {sample && <p className="strip"><span>این‌ها نمونه است.</span><button type="button" onClick={leaveSample}>با عددهای خودم شروع کن</button></p>}
        {fresh && <p className="strip"><span>نسخه‌ی تازه آماده است.</span><button type="button" onClick={fresh}>به‌روز کن</button></p>}
        <Net key={page} instead={(again) => <BrokenPage page={page} again={again} />}><Current /></Net>
      </main>
      <Sheets />
      <Notes />
      <Toast />
    </div>
  );
}

export const App = () => <Net instead={() => <BrokenApp />}><Phases /></Net>;

function Phases() {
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
