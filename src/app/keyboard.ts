import { comeIn } from './motion.ts';
import { getState, setPrefs } from './store.ts';

/*
  A phone lays its keyboard over the page and tells it only when the keyboard is already up. A sheet that then moves out of
  its way is seen to jump. So a sheet that is typed in lies high from the start and never moves; the keyboard only makes its
  lower part longer to scroll, and lifts the buttons at its end.
*/
const root = document.documentElement;
const view = window.visualViewport;
const isTouch = matchMedia('(pointer: coarse)').matches;
/** Less than this is a bar of the browser, not a keyboard. */
const LEAST = 120;
/** A keyboard that is not up after this time does not come. */
const COMES_IN = 900;
/** The number keyboard of an iPhone. After the first time the real height is known. */
const USUAL = 336;
/** Held sideways a phone is low, and its keyboard with it: no keyboard takes more than this part of the screen. */
const MOST = 0.55;
const TYPED = 'input:not([type=checkbox], [type=radio], [type=time], [type=file]), textarea';

/** The one on top, when there are two. */
const sheetNow = (): HTMLElement | null => [...document.querySelectorAll<HTMLElement>('dialog[open]:not([data-leaving])')].at(-1) ?? null;
const typing = (): HTMLElement | null => (document.activeElement?.matches(TYPED) ? (document.activeElement as HTMLElement) : null);

function put(height: number): void {
  sheetNow()?.style.setProperty('--keyboard', `${height}px`);
}

function measure(): void {
  if (!view) return;
  const gone = Math.round(root.clientHeight - view.height);
  const up = gone > LEAST && view.scale < 1.02;
  put(up ? gone : 0);
  const { phase, prefs } = getState();
  const upright = root.clientHeight > root.clientWidth;
  if (up && upright && phase === 'open' && gone !== prefs.keyboard && typing()?.inputMode === 'numeric') {
    setPrefs({ keyboard: gone }, true).catch(() => { /* only a comfort */ });
  }
}

let waiting = 0;
/**
 * Makes room for the keyboard, so that the field is never under it and the phone has no reason to move the page. A phone
 * looks where the field is before it says that the field has the focus, so this is done with the touch that gives it the focus.
 */
export function makeRoom(field: EventTarget | null | undefined): void {
  if (!isTouch || !(field instanceof HTMLElement) || !field.matches(TYPED)) return;
  const height = Math.min(getState().prefs.keyboard || USUAL, Math.round(root.clientHeight * MOST));
  put(height);
  clearTimeout(waiting);
  waiting = window.setTimeout(measure, COMES_IN);

  const body = field.closest<HTMLElement>('.sheet-body');
  if (!body) return;
  const edge = root.clientHeight - height;
  const { bottom } = field.getBoundingClientRect();
  if (bottom < edge - 90) return;
  const was = body.scrollTop;
  body.scrollTop += bottom - (edge - 130);
  const moved = body.scrollTop - was;
  // It is there at once, for the phone to see. Before anything of that is drawn, it starts to glide there from where it was.
  requestAnimationFrame(() => {
    if (moved && body.firstElementChild) comeIn(body.firstElementChild, { transform: [`translateY(${moved}px)`, 'none'] }, 320);
  });
}

view?.addEventListener('resize', measure);
