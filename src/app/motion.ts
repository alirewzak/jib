import { useEffect, useRef, useState } from 'react';

const calm = matchMedia('(prefers-reduced-motion: reduce)');
/** The user asked the phone for less movement. */
export const isCalm = (): boolean => calm.matches;

const COUNT_FOR = 700;
/** A change is made in a sheet, and the sheet needs a moment to leave. */
const SHEET_LEAVES = 300;

/** A number that runs to its new value instead of jumping. It always ends exactly on that value. */
export function useCount(target: number, from = target): number {
  const [shown, setShown] = useState(from);
  const at = useRef(from);
  useEffect(() => {
    const start = at.current;
    const show = (value: number): void => setShown(at.current = value);
    if (start === target || isCalm()) return show(target);
    const begun = performance.now() + (start ? SHEET_LEAVES : 0);
    let frame = requestAnimationFrame(function step(time) {
      const part = Math.min(1, Math.max(0, (time - begun) / COUNT_FOR));
      show(part === 1 ? target : Math.round((start + (target - start) * (1 - (1 - part) ** 3)) / 10_000) * 10_000);
      if (part < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [target]);
  return shown;
}
