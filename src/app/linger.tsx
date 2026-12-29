import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';

interface Stay {
  leaving: boolean;
  /** It has left and is not seen any more, but it may be wanted back. */
  away: boolean;
  /** It took the place of another one that was still there, so it does not come from anywhere. */
  instead: boolean;
  /** To be called when nothing of it is seen any more. */
  gone: () => void;
}
const Staying = createContext<Stay>({ leaving: false, away: false, instead: false, gone: () => {} });
export const useStay = (): Stay => useContext(Staying);
/** Longer than anything takes to leave. */
const LONGEST = 700;

interface Turn<T> { value: T; n: number; instead: boolean; away: boolean }

function Place({ n, leaving, away, instead, onGone, children }: Omit<Stay, 'gone'> & { n: number; onGone: (n: number) => void; children: ReactNode }) {
  const gone = useCallback(() => onGone(n), [n, onGone]);
  const stay = useMemo(() => ({ leaving, away, instead, gone }), [leaving, away, instead, gone]);
  return <Staying value={stay}>{children}</Staying>;
}

/** For things that take turns at one place, such as the sheets for one message after the other: only the first of them comes from outside. */
export function InTurn({ of, children }: { of: string; children: ReactNode }) {
  const stay = useStay();
  const [turn, set] = useState({ of, instead: stay.instead });
  if (turn.of !== of) set({ of, instead: true });
  const own = useMemo(() => ({ ...stay, instead: turn.instead }), [stay, turn.instead]);
  return <Staying value={own}>{children}</Staying>;
}

/**
 * Keeps something on the screen after it was closed, until it has been seen leaving. What is `kept` stays even longer, out
 * of sight, and when the very same thing is opened again it comes back with everything that was typed in it.
 */
export function Linger<T>({ of, kept, children }: { of: T | null; kept?: unknown; children: (value: T) => ReactNode }) {
  // Each opening is a turn of its own: opened again while still leaving, it starts afresh.
  const [{ last, turns, next }, set] = useState<{ last: T | null; turns: readonly Turn<T>[]; next: number }>(() => (
    { last: of, turns: of === null ? [] : [{ value: of, n: 0, instead: false, away: false }], next: 1 }));
  if (last !== of) {
    const back = kept === undefined ? undefined : turns.find((t) => t.value === of);
    set({ last: of, next: next + 1, turns: of === null ? turns
      : [...turns.filter((t) => t !== back && t.value === kept), { value: of, n: back?.n ?? next, instead: last !== null, away: false }] });
  }
  const gone = useCallback((n: number) => set((s) => ({ ...s, turns: s.turns.map((t) => (t.n === n && t.value !== s.last ? { ...t, away: true } : t)) })), []);
  useEffect(() => {
    if (of !== null) return;
    const timer = setTimeout(() => set((s) => (s.last === null ? { ...s, turns: s.turns.map((t) => ({ ...t, away: true })) } : s)), LONGEST);
    return () => clearTimeout(timer);
  }, [of]);
  return turns.filter((t) => t.value === of || t.value === kept || !t.away)
    .map((t) => <Place key={t.n} n={t.n} leaving={t.value !== of} away={t.away} instead={t.instead} onGone={gone}>{children(t.value)}</Place>);
}
