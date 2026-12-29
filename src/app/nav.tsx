import { type JSX, useLayoutEffect, useRef } from 'react';
import type { Hue } from './hues.ts';
import { comeIn, isCalm } from './motion.ts';
import { Icon } from './parts.tsx';
import { go, openNew, type Page, type Tab } from './ui.ts';

const TABS: readonly { page: Tab; name: string; hue: Hue }[] = [
  { page: 'home', name: 'خانه', hue: 'denim' },
  { page: 'spending', name: 'تراکنش‌ها', hue: 'orange' },
  { page: 'budget', name: 'بودجه', hue: 'pink' },
  { page: 'accounts', name: 'حساب‌ها', hue: 'green' },
  { page: 'settings', name: 'تنظیمات', hue: 'slate' },
];

/** Every picture twice: in lines, and full of colour for the page that is open. `w` is what stays white in it, `s` the lighter part. */
const PICTURES: Record<Tab, { line: string[]; full: JSX.Element }> = {
  home: {
    line: ['M3.6 10.7 10.7 4.5a2 2 0 0 1 2.6 0l7.1 6.2a2 2 0 0 1 .7 1.5v6.3a2.5 2.5 0 0 1-2.5 2.5H5.4a2.5 2.5 0 0 1-2.5-2.5v-6.3a2 2 0 0 1 .7-1.5Z', 'M9.6 21v-4.4a2.4 2.4 0 0 1 4.8 0V21'],
    full: <><path d="M2.9 10 10.5 3.4a2.3 2.3 0 0 1 3 0L21.1 10a2.4 2.4 0 0 1 .8 1.8v7a3 3 0 0 1-3 3H5.1a3 3 0 0 1-3-3v-7A2.4 2.4 0 0 1 2.9 10Z" /><path className="w" d="M9.3 21.8v-4.7a2.7 2.7 0 0 1 5.4 0v4.7Z" /></>,
  },
  spending: {
    line: ['M5 5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16l-2.33-1.7L14.33 21 12 19.3 9.67 21l-2.34-1.7L5 21Z', 'M9 8.2h6M9 12.4h4'],
    full: <><path d="M4 4.8a2.6 2.6 0 0 1 2.6-2.6h10.8A2.6 2.6 0 0 1 20 4.8v16.4a.8.8 0 0 1-1.27.65l-2.06-1.5-1.87 1.36a.8.8 0 0 1-.94 0L12 20.35l-1.86 1.36a.8.8 0 0 1-.94 0l-1.87-1.36-2.06 1.5A.8.8 0 0 1 4 21.2Z" /><path className="w" d="M8.4 7.2h7.2a1 1 0 0 1 0 2H8.4a1 1 0 0 1 0-2Zm0 4.4h4.8a1 1 0 0 1 0 2H8.4a1 1 0 0 1 0-2Z" /></>,
  },
  budget: {
    line: ['M20.6 14.2A9 9 0 1 1 9.8 3.4', 'M13.6 4.6a1 1 0 0 1 1.2-1 8 8 0 0 1 5.6 5.6 1 1 0 0 1-1 1.2h-4.6a1.2 1.2 0 0 1-1.2-1.2Z'],
    full: <><path d="M20.5 13.2a1 1 0 0 1 1 1.15A9.7 9.7 0 1 1 9.65 2.5a1 1 0 0 1 1.15 1v8.2a1.5 1.5 0 0 0 1.5 1.5Z" /><path className="s" d="M13.2 3.1a1.2 1.2 0 0 1 1.5-1.15 9.2 9.2 0 0 1 7.35 7.35 1.2 1.2 0 0 1-1.15 1.5H14.7a1.5 1.5 0 0 1-1.5-1.5Z" /></>,
  },
  accounts: {
    line: ['M17.5 7.5V6a2 2 0 0 0-2-2H5.6a2.1 2.1 0 0 0 0 4.2h12.9a2.5 2.5 0 0 1 2.5 2.5v7.3a2.5 2.5 0 0 1-2.5 2.5h-12a3 3 0 0 1-3-3V6.1', 'M21 12.3h-3.7a2 2 0 0 0 0 4H21'],
    full: <><path d="M5.4 3.2h10.1a2.9 2.9 0 0 1 2.9 2.9v.9a3.3 3.3 0 0 1 3.3 3.3v7.7a3.3 3.3 0 0 1-3.3 3.3H6a3.7 3.7 0 0 1-3.7-3.7V6.3a3.1 3.1 0 0 1 3.1-3.1Z" /><path className="w" d="M5.6 5.3h9.6a.85.85 0 0 1 0 1.7H5.6a.85.85 0 0 1 0-1.7Z" /><path className="w" d="M22 11.7h-4.3a2.45 2.45 0 0 0 0 4.9H22Z" /></>,
  },
  settings: { line: [], full: <></> },
};

function Picture({ page }: { page: Tab }) {
  const { line, full } = PICTURES[page];
  if (!line.length) return <Icon name="settings" />;
  return (
    <span className="tab-picture" aria-hidden="true">
      <svg viewBox="0 0 24 24" className="in-lines">{line.map((d) => <path key={d} d={d} />)}</svg>
      <svg viewBox="0 0 24 24" className="in-colour">
        <defs><linearGradient id={`tab-${page}`} x1="0" y1="0" x2=".6" y2="1"><stop /><stop offset="1" /></linearGradient></defs>
        <g fill={`url(#tab-${page})`}>{full}</g>
      </svg>
    </span>
  );
}

/** Lays the drop of glass under the open tab. A tab is as wide as its name needs, so the drop changes its width on the way. */
function useDrop(page: Tab) {
  const nav = useRef<HTMLElement>(null);
  const drop = useRef<HTMLSpanElement>(null);
  const was = useRef<{ left: number; width: number } | null>(null);
  useLayoutEffect(() => {
    const lay = (glide: boolean): void => {
      const tab = nav.current!.querySelector<HTMLElement>('.half [aria-current]');
      const el = drop.current!;
      const from = was.current;
      if (!tab) return void (was.current = null);
      const box = tab.getBoundingClientRect();
      const { width } = box;
      const left = box.left - nav.current!.getBoundingClientRect().left;
      was.current = { left, width };
      el.style.left = `${left}px`;
      el.style.width = `${width}px`;
      // It is in its new place at once, and only seen to come from the old one.
      if (glide && from && from.left !== left) comeIn(el, { transform: [`translateX(${from.left + from.width / 2 - left - width / 2}px) scaleX(${from.width / width})`, 'none'] }, 420);
    };
    lay(true);
    // The names get their real width when the letters have loaded, and the bar when the phone is turned.
    const eye = new ResizeObserver(() => lay(false));
    for (const tab of nav.current!.querySelectorAll('.half .tab')) eye.observe(tab);
    return () => eye.disconnect();
  }, [page]);
  return { nav, drop };
}

/** One piece of glass with the button in its middle. A drop of coloured glass lies under the page that is open, and hops to the next one. */
export function Nav({ page: at, filtered }: { page: Page; filtered: boolean }) {
  const page = at === 'group' ? 'accounts' : at;
  const { nav, drop } = useDrop(page);
  /** On the page that is already open it goes back to the top, as on an iPhone. */
  const pick = (to: Tab): void => (to === page && !filtered ? scrollTo({ top: 0, behavior: isCalm() ? 'auto' : 'smooth' }) : go(to));
  const tab = (t: (typeof TABS)[number]): JSX.Element => (
    <button type="button" key={t.page} className={`tab tab-${t.page}`} data-hue={t.hue} aria-current={t.page === page ? 'page' : undefined} onClick={() => pick(t.page)}><Picture page={t.page} /><span>{t.name}</span></button>
  );
  return (
    <nav ref={nav} className="nav" aria-label="صفحه‌ها">
      <span className="brand"><img src="./icon.svg" alt="" width={44} height={44} />جیب</span>
      <span ref={drop} className="here" data-off={page === 'settings' || undefined} aria-hidden="true">
        <span key={page}>{TABS.map((t) => <i key={t.page} data-hue={t.hue} data-on={t.page === page || undefined} />)}</span>
      </span>
      <button type="button" className="add" onClick={openNew}><Icon name="plus" size={26} /><span>ثبت</span></button>
      <div className="half">{TABS.slice(0, 2).map(tab)}</div>
      <div className="half">{TABS.slice(2, 4).map(tab)}</div>
      {tab(TABS[4]!)}
    </nav>
  );
}
