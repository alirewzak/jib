import { clean, pathOf } from '../core/trace.ts';
import { followState, getState } from './store.ts';
import { noting, route, sheet } from './ui.ts';

/*
  What happened last in the app, for a report about a mistake. It is kept in memory only and goes nowhere by itself. It
  knows pages, kinds of sheets, which button was touched and how smoothly it answered; never a word, a name or an amount.
*/

const LAST = 150;
/** After a touch the pictures are watched for this long. */
const WATCHED = 1_000;
/** Two pictures of a phone are 17 milliseconds apart. From here on one is missing. */
const SLOW = 34;

const steps: { at: number; what: string }[] = [];
/** Each line begins with how many seconds ago it was. */
export const trail = (): string[] => {
  const end = performance.now();
  return steps.map(({ at, what }) => `-${((end - at) / 1_000).toFixed(1)}s ${what}`);
};
export function step(what: string): void {
  steps.push({ at: performance.now(), what });
  if (steps.length > LAST) steps.shift();
}

const PRESSED = 'button, a, summary, select, input, textarea, label';
/** Which thing it is, in the words of the code: its class and its picture. */
function nameOf(target: EventTarget | null): string {
  if (!(target instanceof Element)) return 'nothing';
  const pressed = target.closest(PRESSED);
  const thing = pressed ?? target.closest('[class]') ?? target;
  const picture = thing.querySelector('[data-icon]')?.getAttribute('data-icon');
  const of = typeof thing.className === 'string' ? thing.className.trim().split(/\s+/).filter(Boolean) : [];
  const where = target.closest('.about, dialog, .toast, .nav, .gate, .main-area');
  return `${pressed ? '' : 'no button, '}${[thing.localName, ...of].join('.')}${picture ? ` [${picture}]` : ''}${where ? ` in ${where.localName}.${where.classList[0] ?? ''}` : ''}`;
}

const topSheet = (): Element | undefined => [...document.querySelectorAll('dialog[open]')].at(-1);
let watchedUntil = 0;
/** Looks at every picture that is drawn after a touch: whether one came late, and whether something moved that should not. */
function watchPictures(): void {
  const begun = performance.now();
  const running = watchedUntil > begun;
  watchedUntil = begun + WATCHED;
  if (running) return;
  let before = begun;
  let count = 0;
  const late: string[] = [];
  const places: Record<string, number[]> = { sheet: [], page: [], view: [] };
  const see = (name: string, value: number | undefined): void => {
    const seen = places[name]!;
    if (value !== undefined && Math.abs(value - (seen.at(-1) ?? Infinity)) >= 1) seen.push(Math.round(value));
  };
  requestAnimationFrame(function look(at) {
    if (at - before > SLOW) late.push(`${Math.round(at - before)}ms at ${Math.round(at - begun)}`);
    before = Math.max(at, before);
    count++;
    see('sheet', topSheet()?.getBoundingClientRect().top);
    see('page', scrollY);
    see('view', window.visualViewport?.offsetTop);
    if (at < watchedUntil && !document.hidden) return void requestAnimationFrame(look);
    watchedUntil = 0;
    const moved = Object.entries(places).filter(([, values]) => values.length > 1).map(([name, values]) => `${name} ${pathOf(values)}`);
    step(`${count} frames${late.length ? `, late: ${late.slice(0, 6).join(', ')}` : ''}${moved.length ? `, moved: ${moved.join(', ')}` : ''}`);
  });
}

const mistake = (e: unknown): string => (e instanceof Error ? `${e.name}: ${e.message} ${(e.stack ?? '').match(/[\w.-]+\.js:\d{1,3}:\d+/g)?.slice(0, 4).join(' ') ?? ''}` : String(e));
/** Something in the app itself went wrong. */
export const tellMistake = (e: unknown): void => step(clean(`error ${mistake(e)}`));

export function startTrail(): void {
  let down: { x: number; y: number; name: string; clicked: boolean } | null = null;
  addEventListener('pointerdown', (e) => {
    const onButton = e.target instanceof Element && e.target.closest(PRESSED);
    down = onButton ? { x: e.clientX, y: e.clientY, name: nameOf(e.target), clicked: false } : null;
    watchPictures();
  }, { capture: true, passive: true });
  addEventListener('click', (e) => {
    if (down) down.clicked = true;
    step(`tap ${nameOf(e.target)} at ${Math.round(e.clientX)},${Math.round(e.clientY)}`);
  }, { capture: true, passive: true });
  // A finger that came down on a button and went without a tap: it scrolled, or the button lost it.
  for (const type of ['pointerup', 'pointercancel'] as const) {
    addEventListener(type, (e) => {
      const was = down;
      if (!was) return;
      const far = Math.round(Math.hypot(e.clientX - was.x, e.clientY - was.y));
      setTimeout(() => { if (!was.clicked) step(`no tap (${type}, ${far}px): ${was.name}`); }, 400);
    }, { capture: true, passive: true });
  }

  const page = (): void => step(`page ${route.get().page}${[...route.get().query.keys()].map((k) => ` ${k}`).join('')}`);
  page();
  route.follow(page);
  /** Says it only when it is something else than before. */
  const news = (of: { follow: (listener: () => void) => unknown }, say: () => string): void => {
    let last = say();
    of.follow(() => {
      if (say() !== last) step(last = say());
    });
  };
  news(sheet, () => `sheet ${sheet.get()?.kind ?? 'closed'}`);
  news(noting, () => (noting.get() ? 'note' : 'note closed'));
  news({ follow: followState }, () => `app ${getState().phase}`);

  addEventListener('error', (e) => tellMistake(e.error ?? e.message));
  addEventListener('unhandledrejection', (e) => tellMistake(e.reason));
  document.addEventListener('visibilitychange', () => step(document.hidden ? 'away' : 'back'));
  let height = 0;
  window.visualViewport?.addEventListener('resize', () => {
    const now = Math.round(window.visualViewport!.height);
    if (Math.abs(now - height) > 60) step(`view ${Math.round(window.visualViewport!.width)}x${height = now}`);
  });
}
