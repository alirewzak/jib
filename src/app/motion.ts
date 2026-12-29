import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';

const calm = matchMedia('(prefers-reduced-motion: reduce)');
/** The user asked the phone for less movement. */
export const isCalm = (): boolean => calm.matches;

/** The curve of the sheets on an iPhone. */
export const GLIDE = 'cubic-bezier(.32, .72, 0, 1)';
const AWAY = 'cubic-bezier(.42, 0, .9, .55)';

/**
 * Moves something. Only its place, size and opacity, and only a simple curve: a phone runs those beside everything else
 * that goes on. Any other movement has to wait its turn, and is seen to jump.
 */
export const comeIn = (el: Element, frames: { transform?: string[]; opacity?: number[] }, duration: number): Animation =>
  el.animate(frames, { duration: isCalm() ? 1 : duration, easing: GLIDE, fill: 'backwards' });
/** It stays where it went, until it is taken off the page. */
export const goAway = (el: Element, frames: { transform?: string[]; opacity?: number[] }, duration: number): Animation =>
  el.animate(frames, { duration: isCalm() ? 1 : duration, easing: AWAY, fill: 'forwards' });

const COUNT_FOR = 700;
/** A change is made in a sheet, and the sheet needs a moment to leave. */
const SHEET_LEAVES = 300;

/**
 * Lets a number run to its new value instead of jumping. It always ends exactly on that value. Written straight onto the
 * page: nothing else changes with it, so nothing else has to be drawn again.
 */
export function useRunning(ref: RefObject<HTMLElement | null>, target: number, first: number, write: (value: number) => string): void {
  const at = useRef(first);
  useLayoutEffect(() => {
    const start = at.current;
    const show = (value: number): void => {
      at.current = value;
      if (ref.current) ref.current.textContent = write(value);
    };
    if (start === target || isCalm() || !ref.current) return show(target);
    show(start);
    const begun = performance.now() + (start ? SHEET_LEAVES : 0);
    let frame = requestAnimationFrame(function step(time) {
      const part = Math.min(1, Math.max(0, (time - begun) / COUNT_FOR));
      show(part === 1 ? target : Math.round((start + (target - start) * (1 - (1 - part) ** 3)) / 10_000) * 10_000);
      if (part < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [target]);
}

/** False until the thing is in sight, above the bar with the tabs; then true, and it stays so. With nothing to wait for it is true at once. */
export function useSeen(ref: RefObject<Element | null>, wait: boolean): boolean {
  const [seen, setSeen] = useState(!wait || isCalm());
  useEffect(() => {
    if (seen) return;
    const eye = new IntersectionObserver((news) => { if (news.some((n) => n.isIntersecting)) setSeen(true); }, { threshold: 0.3, rootMargin: '0px 0px -80px' });
    eye.observe(ref.current!);
    return () => eye.disconnect();
  }, [seen]);
  return seen;
}
