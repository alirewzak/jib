import { type CSSProperties, type ReactNode, type RefObject, useEffect, useRef } from 'react';

/** The pocket is the one character of this app. Everything it does answers something the user did. */
export type Mood = 'glad' | 'joy' | 'sorry' | 'shut' | 'asleep' | 'shy' | 'thinking';

const SEAM = 'M18 112v92c0 7 3 11 10 14 44 17 88 30 134 36 13 2 23 2 36 0 46-6 90-19 134-36 7-3 10-7 10-14v-92';
const HEM = 'M34 79h292';
const CLOTH = 'M20 58h320c9 0 15 6 15 15v132c0 11-5 18-15 22-46 18-92 32-140 38-14 2-26 2-40 0-48-6-94-20-140-38-10-4-15-11-15-22V73c0-9 6-15 15-15z';
const BAND = 'M20 58h320c9 0 15 6 15 15v25H5V73c0-9 6-15 15-15z';

const CLOSED: readonly Mood[] = ['shut', 'asleep', 'joy'];

function Mouth({ mood }: { mood: Mood }): ReactNode {
  switch (mood) {
    case 'joy': return <g><path d="M164 123h32c-1 12-7 18-16 18s-15-6-16-18z" fill="#14233a" /><path d="M171 137c5-5 13-5 18 0-5 5-13 5-18 0z" fill="#ef7d6b" /></g>;
    case 'sorry': return <path className="thread" d="M171 131q9-9 18 0" />;
    case 'thinking': return <path className="thread" d="M172 129h16" />;
    case 'shy': case 'asleep': return null;
    default: return <path className="thread" d="M168 125q12 13 24 0" />;
  }
}

/** Eyes that blink at odd moments and look where the finger or the mouse is. */
function useLife(ref: RefObject<HTMLElement | null>, awake: boolean): void {
  useEffect(() => {
    const el = ref.current;
    if (!el || !awake) return;
    let blinking = 0;
    let resting = 0;
    let frame = 0;
    const blink = (): void => {
      if (!document.hidden) {
        el.dataset.blink = '';
        setTimeout(() => delete el.dataset.blink, 140);
      }
      blinking = window.setTimeout(blink, 2_400 + Math.random() * 3_800);
    };
    blinking = window.setTimeout(blink, 1_800);
    const pupils = [...el.querySelectorAll<HTMLElement>('.pupil')];
    const look = (x: number, y: number): void => { for (const p of pupils) p.style.transform = x || y ? `translate(${(x * 40).toFixed(1)}%, ${(y * 40).toFixed(1)}%)` : ''; };
    const follow = (e: PointerEvent): void => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const box = el.getBoundingClientRect();
        const [dx, dy] = [e.clientX - (box.left + box.width / 2), e.clientY - (box.top + box.height * 0.44)];
        const far = Math.max(90, Math.hypot(dx, dy));
        look(dx / far, dy / far);
      });
      clearTimeout(resting);
      if (e.pointerType !== 'mouse') resting = window.setTimeout(() => look(0, 0), 1_400);
    };
    // A finger is looked at when it comes down. While it scrolls, nothing here may cost the page any time.
    if (matchMedia('(pointer: fine)').matches) addEventListener('pointermove', follow, { passive: true });
    addEventListener('pointerdown', follow, { passive: true });
    return () => {
      clearTimeout(blinking);
      clearTimeout(resting);
      cancelAnimationFrame(frame);
      removeEventListener('pointermove', follow);
      removeEventListener('pointerdown', follow);
    };
  }, [awake]);
}

/**
 * `full` says how far the notes stick out, 0 to 1. Each part that moves is a picture of its own on top of the others:
 * so a phone only moves finished pictures, and does not have to paint the whole pocket for every blink.
 */
export function Jib({ mood = 'glad', full = 1, greet = false, act, children }: {
  mood?: Mood; full?: number; greet?: boolean; act?: string | undefined; children?: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const closed = CLOSED.includes(mood);
  useLife(ref, !closed && mood !== 'thinking' && mood !== 'shy');
  return (
    <div ref={ref} className="jib" data-mood={mood} data-greet={greet || undefined} data-act={act} data-bare={!children || undefined} style={{ '--full': full } as CSSProperties}>
      <div className="figure" aria-hidden="true">
        <svg className="note back" viewBox="0 0 360 270"><g transform="rotate(9 230 60)"><rect x="176" y="14" width="104" height="124" rx="9" fill="#2f9e68" /><rect x="185" y="23" width="86" height="106" rx="5" fill="none" stroke="#bdebd2" strokeWidth="3" /></g></svg>
        <svg className="note front" viewBox="0 0 360 270"><g transform="rotate(-7 140 60)"><rect x="76" y="4" width="122" height="134" rx="10" fill="#f4fff9" stroke="#43b27b" strokeWidth="2" /><rect x="86" y="14" width="102" height="116" rx="6" fill="none" stroke="#43b27b" strokeWidth="4" /><circle cx="137" cy="42" r="15" fill="#43b27b" /></g></svg>
        <svg className="cloth" viewBox="0 0 360 270">
          <path d={CLOTH} fill="#2f66ae" />
          <path d={BAND} fill="#24538f" />
          <path className="stitch" d={HEM} />
          <path className="stitch" d={SEAM} />
          {[21, 339].map((x) => <g key={x}><circle cx={x} cy="79" r="6.2" fill="#e3a83c" /><circle cx={x} cy="79" r="2.4" fill="#a9721a" /></g>)}
        </svg>
        <div className="face">
          <svg viewBox="0 0 360 270">
            {closed && [150, 210].map((x) => <path key={x} className="lid" transform={`translate(${x} 118)`} d={mood === 'joy' ? 'M-11 4q11-14 22 0' : 'M-11-1q11 11 22 0'} />)}
            {mood === 'sorry' && <path className="brow" d="M139 100l15-6M221 100l-15-6" />}
            <Mouth mood={mood} />
          </svg>
          {(mood === 'shy' || mood === 'asleep') && <i className="puff" />}
          {!closed && [150, 210].map((x) => <span key={x} className="ball" style={{ left: `${(x / 360) * 100}%` }}><i className="pupil" /></span>)}
        </div>
      </div>
      {mood === 'asleep' && <span className="snore" aria-hidden="true"><i>خُر</i><i>پُف</i></span>}
      {children && <div className="belly">{children}</div>}
    </div>
  );
}

/** Flies out of an empty pocket. */
export const Moth = () => (
  <svg className="moth" viewBox="0 0 40 30" width={34} height={26} aria-hidden="true">
    <g><path d="M20 15C14 2 3 3 3 10c0 6 8 9 17 6z" fill="#c9a87a" /><path d="M20 16C13 15 7 19 9 24c2 4 9 1 11-6z" fill="#dcc29c" /></g>
    <g><path d="M20 15C26 2 37 3 37 10c0 6-8 9-17 6z" fill="#c9a87a" /><path d="M20 16c7-1 13 3 11 8-2 4-9 1-11-6z" fill="#dcc29c" /></g>
    <path d="M20 9v14M20 9l-4-5M20 9l4-5" stroke="#7a5c33" strokeWidth="2.4" strokeLinecap="round" fill="none" />
  </svg>
);

/** What an empty place looks like: a pocket with nothing in it but a moth. */
export const EmptyPocket = () => <div className="empty-pocket"><Jib full={0} /><Moth /></div>;
