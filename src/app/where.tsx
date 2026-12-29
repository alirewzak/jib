import { type CSSProperties, type PointerEvent, type ReactNode, useRef, useState } from 'react';
import { fa } from '../core/digits.ts';
import type { Budget } from '../core/ledger.ts';
import { inShort, type Rial, short } from '../core/money.ts';
import { type Month, monthName } from '../core/shamsi.ts';
import { gather } from '../core/shares.ts';
import { hueOf, lightsOf } from './hues.ts';
import { GLIDE, isCalm, useRunning, useSeen } from './motion.ts';
import { Icon, Patch } from './parts.tsx';
import { go, openSheet } from './ui.ts';

/**
 * Where the money of this month went. The light on the card has the colours of what took the most, so every month looks like
 * itself. The first time it comes in sight the light opens, the sum runs up and the bars grow; glass that is touched lights up.
 */
export function Where({ budget, nameless, month, greet, children }: { budget: Budget; nameless: Rial; month: Month; greet: boolean; children?: ReactNode }) {
  const [all, setAll] = useState(false);
  const card = useRef<HTMLDivElement>(null);
  const sum = useRef<HTMLElement>(null);
  const spot = useRef<HTMLElement>(null);
  const seen = useSeen(card, greet);

  const { big, rest, whole } = gather([
    ...budget.rows.map(({ category: c, spent, left }) => ({ item: { id: c.id, name: c.name, icon: c.icon, over: (left ?? 0) < 0, open: () => go('spending', `c=${c.id}`) }, size: spent })),
    { item: { id: '', name: 'بی‌اسم', icon: 'ask', over: false, open: () => openSheet({ kind: 'name' }) }, size: nameless },
  ]);
  const largest = big[0]?.size ?? 1;
  useRunning(sum, seen ? whole : 0, seen ? whole : 0, (now) => inShort(now, whole).number);

  /** Glass lights up from the point where it is touched. */
  const touched = (e: PointerEvent<HTMLElement>): void => {
    const { left, top } = e.currentTarget.getBoundingClientRect();
    const at = `translate(${e.clientX - left}px, ${e.clientY - top}px)`;
    if (!isCalm()) spot.current!.animate([{ transform: `${at} scale(.3)`, opacity: 0.95 }, { transform: `${at} scale(1)`, opacity: 0 }], { duration: 800, easing: GLIDE });
  };

  return (
    <div className="where-to">
      <div ref={card} className="glow" data-waiting={!seen || undefined} onPointerDown={touched}>
        <span className="lights" aria-hidden="true">
          {lightsOf([...big, ...rest].map(({ item }) => hueOf(item.icon))).map((hue) => <i key={hue} data-hue={hue} />)}
          <b ref={spot} />
        </span>
        <div className="glow-sum">
          <h3>خرجِ {monthName(month)} تا امروز</h3>
          <p aria-label={`${short(whole)} تومان`} role="text"><b ref={sum}>{inShort(whole).number}</b> {inShort(whole).unit} تومان</p>
          {children}
        </div>
        <ul className="pane">
          {[...big, ...(all ? rest : [])].map(({ item: { id, name, icon, over, open }, size }, n) => (
            <li key={id} data-hue={hueOf(icon)} style={{ '--n': n, '--part': Math.max(0.018, size / largest) } as CSSProperties} className={n >= big.length ? 'late' : undefined}>
              <button type="button" className="share" onClick={open}>
                <Patch icon={icon} />
                <span className="share-name"><span>{name}</span>{over && <small><Icon name="warn" size={16} /><span>از سقف رد شد</span></small>}</span>
                <b>{short(size)}</b>
                <span className="bar" aria-hidden="true"><i /></span>
              </button>
            </li>
          ))}
          {rest.length > 0 && (
            <li>
              <button type="button" className="others" aria-expanded={all} onClick={() => setAll(!all)}>
                {all ? <span>جمعش کن</span> : (
                  <>
                    <span className="drops" aria-hidden="true">{rest.slice(0, 4).map(({ item }) => <i key={item.id} data-hue={hueOf(item.icon)} />)}</span>
                    <span>{fa(rest.length)} {rest.some(({ item }) => !item.id) ? 'موردِ' : 'دسته‌ی'} دیگر</span>
                    <b>{short(rest.reduce((total, r) => total + r.size, 0))}</b>
                  </>
                )}
              </button>
            </li>
          )}
        </ul>
      </div>
    </div>
  );
}
