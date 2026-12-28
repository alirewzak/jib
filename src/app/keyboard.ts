import { getState, setPrefs } from './store.ts';

/*
  A phone lays its keyboard over the page and tells only the visual viewport. From there the styles learn how much of the
  page is covered, so that an open sheet stands on the keyboard and not behind it.
*/
const root = document.documentElement;
const view = window.visualViewport;
/** Less than this is a bar of the browser, not a keyboard. */
const LEAST = 120;
/** A keyboard that is not up after this time does not come. */
const COMES_IN = 900;

/** `height` is taken from what is seen. When the phone has also moved the page up by `moved`, less of it is covered. */
function put(height: number, moved = 0): void {
  root.style.setProperty('--keyboard', `${height}px`);
  root.style.setProperty('--covered', `${Math.max(0, height - moved)}px`);
  root.toggleAttribute('data-keyboard', height > 0);
}

function measure(): void {
  if (!view) return;
  const gone = Math.round(root.clientHeight - view.height);
  const up = gone > LEAST && view.scale < 1.02;
  put(up ? gone : 0, Math.round(view.offsetTop));
  const { phase, prefs } = getState();
  if (up && phase === 'open' && gone !== prefs.keyboard && (document.activeElement as HTMLElement | null)?.inputMode === 'numeric') {
    setPrefs({ keyboard: gone }).catch(() => { /* only a comfort */ });
  }
}

let waiting = 0;
/**
 * Gives a field in a sheet that is just coming in the focus. There is room for the keyboard before it is up, as much as it
 * took the last time, so the sheet goes straight to its place.
 */
export function focusOnTheWay(field: HTMLElement): void {
  const { keyboard } = getState().prefs;
  if (keyboard && navigator.userActivation?.isActive) {
    put(keyboard);
    clearTimeout(waiting);
    waiting = window.setTimeout(measure, COMES_IN);
  }
  // Safari moves the page to where the field is at this moment, still below the edge. One above the page it leaves alone.
  field.style.transform = 'translateY(-2000px)';
  field.focus({ preventScroll: true });
  requestAnimationFrame(() => { field.style.transform = ''; });
}

view?.addEventListener('resize', measure);
view?.addEventListener('scroll', measure);
