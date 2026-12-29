import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';

interface Stay {
  leaving: boolean;
  /** It took the place of another one that was still there, so it does not come from anywhere. */
  instead: boolean;
  /** To be called when nothing of it is seen any more. */
  gone: () => void;
}
const Staying = createContext<Stay>({ leaving: false, instead: false, gone: () => {} });
export const useStay = (): Stay => useContext(Staying);
/** Longer than anything takes to leave. */
const LONGEST = 700;

/** Keeps something on the screen after it was closed, until it has been seen leaving. */
export function Linger<T>({ of, children }: { of: T | null; children: (value: T) => ReactNode }) {
  // Each opening is a turn of its own: opened again while still leaving, it starts afresh.
  const [{ last, shown, turn, instead }, set] = useState({ last: of, shown: of, turn: 0, instead: false });
  if (last !== of) set({ last: of, shown: of ?? shown, turn: of === null ? turn : turn + 1, instead: of === null ? instead : last !== null });
  const leaving = of === null && shown !== null;
  const gone = useCallback(() => set((s) => (s.last === null ? { ...s, shown: null } : s)), []);
  useEffect(() => {
    if (!leaving) return;
    const timer = setTimeout(gone, LONGEST);
    return () => clearTimeout(timer);
  }, [leaving, gone]);
  const stay = useMemo(() => ({ leaving, instead, gone }), [leaving, instead, gone]);
  const value = of ?? shown;
  return value === null ? null : <Staying key={turn} value={stay}>{children(value)}</Staying>;
}
