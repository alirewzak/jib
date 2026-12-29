import { type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ABOUT, type About, type AboutId } from './about.ts';
import { Linger, useStay } from './linger.tsx';
import { Jib } from './mascot.tsx';
import { goAway } from './motion.ts';
import { Icon } from './parts.tsx';
import { noting, openNote } from './ui.ts';

/** Between the bubble and the edge of the screen, and between the bubble and the "i" it grows out of. */
const EDGE = 12;
const GAP = 9;
/** A finger that taps while the page is still coming to rest moves it a little. */
const STILL = 24;

/** Puts the bubble under its "i", or above it where there is more room; never over the edge, and never under a keyboard. */
function place(bubble: HTMLElement, from: DOMRect): void {
  const view = window.visualViewport;
  const top = view?.offsetTop ?? 0;
  const below = top + (view?.height ?? innerHeight) - EDGE - from.bottom - GAP;
  const above = from.top - GAP - top - EDGE;
  bubble.style.maxBlockSize = `${Math.max(below, above)}px`;
  const { offsetWidth: width, offsetHeight: height } = bubble;
  const under = height <= below || below >= above;
  const middle = from.left + from.width / 2;
  // The layer knows how far the sides are, also when a phone is held sideways and has its camera there.
  const { paddingLeft, paddingRight } = getComputedStyle(bubble.parentElement!);
  const left = Math.min(Math.max(middle - width / 2, parseFloat(paddingLeft)), document.documentElement.clientWidth - parseFloat(paddingRight) - width);
  bubble.style.left = `${left}px`;
  bubble.style.top = `${under ? from.bottom + GAP : from.top - GAP - height}px`;
  bubble.style.transformOrigin = `${middle - left}px ${under ? -GAP - from.height / 2 : height + GAP + from.height / 2}px`;
}

/**
 * The pocket tells what a part is for. It lies above everything, an open sheet too, on a clear layer that takes the next tap:
 * so a tap anywhere closes the bubble and does nothing else.
 */
function Bubble({ of, from, onClose }: { of: AboutId; from: RefObject<HTMLElement | null>; onClose: () => void }) {
  const layer = useRef<HTMLDivElement>(null);
  const bubble = useRef<HTMLDivElement>(null);
  const { leaving, gone } = useStay();
  const { text, parts = [] }: About = ABOUT[of];

  useLayoutEffect(() => {
    layer.current!.showPopover();
    place(bubble.current!, from.current!.getBoundingClientRect());
  }, []);
  useLayoutEffect(() => {
    if (leaving) goAway(bubble.current!, { transform: ['none', 'scale(.6)'], opacity: [1, 0] }, 150).finished.then(gone, () => {});
  }, [leaving, gone]);

  useEffect(() => {
    if (leaving) return;
    const key = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      // The sheet below would hear it as well, and close too.
      e.stopPropagation();
      e.preventDefault();
      onClose();
    };
    const start = from.current!.getBoundingClientRect().top;
    const scrolled = (): void => { if (Math.abs(from.current!.getBoundingClientRect().top - start) > STILL) onClose(); };
    addEventListener('keydown', key, true);
    addEventListener('scroll', scrolled, { capture: true, passive: true });
    addEventListener('resize', onClose);
    return () => {
      removeEventListener('keydown', key, true);
      removeEventListener('scroll', scrolled, true);
      removeEventListener('resize', onClose);
    };
  }, [leaving]);

  return (
    <div ref={layer} popover="manual" className="about" data-leaving={leaving || undefined} onMouseDown={(e) => e.preventDefault()} onClick={onClose}>
      <div ref={bubble} className="about-in" role="note">
        <div className="about-say"><Jib greet /><p>{text}</p></div>
        {parts.length > 0 && <ul>{parts.map(([icon, about]) => <li key={icon}><span><Icon name={icon} size={16} /></span>{about}</li>)}</ul>}
        {!noting.get() && <button type="button" className="about-note" onClick={() => openNote({ place: of })}><Icon name="note" size={16} />مشکلی دیدی یا ایده‌ای داری؟</button>}
      </div>
    </div>
  );
}

/** A quiet "i" beside whatever may need a word. A field that is being typed in keeps the focus, and a phone its keyboard. */
export function Info({ of }: { of: AboutId }) {
  const picture = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="info" aria-label={`راهنمای ${ABOUT[of].name}`} aria-expanded={open} onMouseDown={(e) => e.preventDefault()} onClick={() => setOpen(!open)}>
        <span ref={picture}><Icon name="info" size={20} /></span>
      </button>
      <Linger of={open ? of : null}>{(id) => <Bubble of={id} from={picture} onClose={() => setOpen(false)} />}</Linger>
    </>
  );
}

/** A heading, and beside it the "i" that says what this part is for. */
export const Title = ({ of, as: Heading = 'h2', children }: { of: AboutId; as?: 'h1' | 'h2'; children: ReactNode }) => (
  <div className="titled"><Heading>{children}</Heading><Info of={of} /></div>
);
