import { step } from './trail.ts';

/** Two taps closer together than this, in time and in place, were meant as one. */
const TWICE = 350;
const NEAR = 25;

/** What a tap is for: a button, or the field that a label belongs to. */
const thingAt = (target: Element): Element => {
  const label = target.closest('label');
  return label ? label.control ?? label : target.closest('button, a, summary') ?? target;
};

/**
 * With the first of two quick taps something else may come to lie under the finger: another question, or the page below a sheet
 * that is leaving. The second one was not meant for that, so it does nothing. On the same button both of them count.
 */
export function startTaps(): void {
  let last: { at: number; x: number; y: number; on: Element } | null = null;
  addEventListener('click', (e) => {
    // Keys, and what a label passes on to its field, have no place.
    if (!e.isTrusted || !e.detail || !(e.target instanceof Element)) return;
    const { timeStamp: at, clientX: x, clientY: y } = e;
    const on = thingAt(e.target);
    if (last && on !== last.on && at - last.at < TWICE && Math.hypot(x - last.x, y - last.y) < NEAR) {
      e.preventDefault();
      e.stopPropagation();
      // A third one in a row was not meant for it either.
      last = { ...last, at };
      return step('second tap, left out');
    }
    last = { at, x, y, on };
  }, { capture: true });
}
