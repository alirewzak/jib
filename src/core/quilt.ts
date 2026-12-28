/** Shares laid out as a patchwork: the area of each patch is its share of the whole. */
export interface Share<T> { item: T; size: number }
/** Place and size as parts of the cloth, 0 to 1. `x` runs from the first side, so it follows the direction of the page. */
export interface Patch<T> { item: T; x: number; y: number; w: number; h: number }

const MOST = 7;
const CRUMB = 0.055;
const total = (list: readonly Share<unknown>[]): number => list.reduce((sum, s) => sum + s.size, 0);
const inOrder = <T>(list: readonly Share<T>[]): Share<T>[] => list.filter((s) => s.size > 0).sort((a, b) => b.size - a.size);

/** Keeps the shares that are big enough for a patch of their own and puts the others together. */
export function gather<T>(shares: readonly Share<T>[]): { big: Share<T>[]; rest: { size: number; items: T[] } | null } {
  const list = inOrder(shares);
  const least = total(list) * CRUMB;
  const own = list.length > MOST ? list.slice(0, MOST - 1) : list;
  const big = own.filter((s) => s.size >= least);
  const small = list.slice(big.length);
  return small.length > 1 ? { big, rest: { size: total(small), items: small.map((s) => s.item) } } : { big: list, rest: null };
}

/**
 * Fills the cloth strip by strip along its shorter side, and closes a strip as soon as one more patch would make its patches thinner.
 * `ratio` is width divided by height.
 */
export function quilt<T>(shares: readonly Share<T>[], ratio: number): Patch<T>[] {
  const list = inOrder(shares);
  const unit = ratio / total(list);
  const patches: Patch<T>[] = [];
  let [x, y, w, h] = [0, 0, ratio, 1];

  for (let from = 0; from < list.length;) {
    const side = Math.min(w, h);
    /** The longest side against the shortest one, in the worst patch of this strip. */
    const worst = (strip: readonly Share<T>[]): number => {
      const area = total(strip) * unit;
      const depth = area / side;
      return Math.max(...strip.map((s) => { const length = (s.size * unit) / depth; return Math.max(length / depth, depth / length); }));
    };
    let to = from + 1;
    while (to < list.length && worst(list.slice(from, to + 1)) <= worst(list.slice(from, to))) to++;

    const strip = list.slice(from, to);
    const depth = (total(strip) * unit) / side;
    let along = 0;
    for (const { item, size } of strip) {
      const length = (size * unit) / depth;
      patches.push(w >= h
        ? { item, x: x / ratio, y: y + along, w: depth / ratio, h: length }
        : { item, x: (x + along) / ratio, y, w: length / ratio, h: depth });
      along += length;
    }
    if (w >= h) [x, w] = [x + depth, w - depth];
    else [y, h] = [y + depth, h - depth];
    from = to;
  }
  return patches;
}
