import { type PointerEvent, type RefObject, useRef } from 'react';
import { type Hue, lightsOf } from './hues.ts';
import { GLIDE, isCalm, useSeen } from './motion.ts';

/** A card of light. It opens the first time it comes in sight, when there is anything to wait for, and glass that is touched lights up. */
export function useGlow(wait: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const spot = useRef<HTMLElement>(null);
  const seen = useSeen(ref, wait);
  /** Glass lights up from the point where it is touched. */
  const onPointerDown = (e: PointerEvent<HTMLElement>): void => {
    const { left, top } = e.currentTarget.getBoundingClientRect();
    const at = `translate(${e.clientX - left}px, ${e.clientY - top}px)`;
    if (!isCalm()) spot.current!.animate([{ transform: `${at} scale(.3)`, opacity: 0.95 }, { transform: `${at} scale(1)`, opacity: 0 }], { duration: 800, easing: GLIDE });
  };
  return { seen, spot, card: { ref, className: 'glow', 'data-waiting': !seen || undefined, onPointerDown } };
}

/** The colours that shine on it, the most important one first. */
export const Lights = ({ hues, spot }: { hues: readonly Hue[]; spot: RefObject<HTMLElement | null> }) => (
  <span className="lights" aria-hidden="true">{lightsOf(hues).map((hue) => <i key={hue} data-hue={hue} />)}<b ref={spot} /></span>
);
