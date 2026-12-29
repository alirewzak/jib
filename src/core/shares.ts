/** One part of a whole, for showing where money went. */
export interface Share<T> { item: T; size: number }

const MOST = 4;

/** The biggest shares, which are shown by name, and the others that wait behind them. One alone does not have to wait. */
export function gather<T>(shares: readonly Share<T>[]): { big: Share<T>[]; rest: Share<T>[]; whole: number } {
  const list = shares.filter((s) => s.size > 0).sort((a, b) => b.size - a.size);
  const shown = list.length > MOST + 1 ? MOST : list.length;
  return { big: list.slice(0, shown), rest: list.slice(shown), whole: list.reduce((sum, s) => sum + s.size, 0) };
}
