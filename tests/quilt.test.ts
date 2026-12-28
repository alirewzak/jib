import { describe, expect, test } from 'vitest';
import { DEFAULT_CATEGORIES, SOURCES } from '../src/core/model.ts';
import { gather, type Patch, quilt } from '../src/core/quilt.ts';
import { hueOf } from '../src/app/hues.ts';
import { CATEGORY_ICONS } from '../src/app/shapes.ts';

const cloth = (sizes: number[], ratio = 1.5): Patch<number>[] => quilt(sizes.map((size, item) => ({ item, size })), ratio);
const overlap = (a: Patch<unknown>, b: Patch<unknown>): boolean =>
  a.x < b.x + b.w - 1e-9 && b.x < a.x + a.w - 1e-9 && a.y < b.y + b.h - 1e-9 && b.y < a.y + a.h - 1e-9;

describe('the patchwork of a month', () => {
  test('each patch covers exactly its share of the cloth', () => {
    const sizes = [1_200, 710, 600, 570, 520, 429, 86];
    const total = sizes.reduce((a, b) => a + b);
    for (const p of cloth(sizes)) expect(p.w * p.h).toBeCloseTo(sizes[p.item]! / total, 9);
  });

  test('patches stay inside the cloth and never lie on each other', () => {
    for (const sizes of [[5], [3, 3], [9, 1], [8, 5, 3, 2, 1, 1], [100, 40, 30, 20, 10, 9, 8]]) {
      const patches = cloth(sizes, 2.1);
      expect(patches).toHaveLength(sizes.length);
      for (const p of patches) {
        expect(p.x).toBeGreaterThanOrEqual(0);
        expect(p.y).toBeGreaterThanOrEqual(0);
        expect(p.x + p.w).toBeLessThanOrEqual(1 + 1e-9);
        expect(p.y + p.h).toBeLessThanOrEqual(1 + 1e-9);
      }
      patches.forEach((a, i) => patches.slice(i + 1).forEach((b) => expect(overlap(a, b)).toBe(false)));
    }
  });

  test('the biggest one starts in the first corner', () => {
    const biggest = cloth([300, 900, 400]).find((p) => p.item === 1)!;
    expect([biggest.x, biggest.y]).toEqual([0, 0]);
  });

  test('ordinary months give patches that are easy to read, not thin strips', () => {
    const ratio = 1.5;
    for (const p of cloth([1_200, 710, 600, 570, 520, 429, 350], ratio)) {
      const shape = (p.w * ratio) / p.h;
      expect(Math.max(shape, 1 / shape)).toBeLessThan(2.6);
    }
  });

  test('nothing to show gives nothing', () => {
    expect(cloth([])).toEqual([]);
    expect(cloth([0, -5])).toEqual([]);
  });
});

describe('gathering the small ones', () => {
  const rows = (...sizes: number[]) => sizes.map((size, item) => ({ item, size }));

  test('several crumbs become one patch, and nothing is lost', () => {
    const { big, rest } = gather(rows(500, 300, 20, 100, 10, 30));
    expect(big.map((r) => r.item)).toEqual([0, 1, 3]);
    expect(rest!.size).toBe(60);
    expect([...rest!.items].sort()).toEqual([2, 4, 5]);
  });

  test('a single crumb stays itself, because gathering it would only hide its name', () => {
    const { big, rest } = gather(rows(500, 300, 10));
    expect(big.map((r) => r.item)).toEqual([0, 1, 2]);
    expect(rest).toBeNull();
  });

  test('never more than seven patches', () => {
    const { big, rest } = gather(rows(20, 19, 18, 17, 16, 15, 14, 13, 12));
    expect(big).toHaveLength(6);
    expect(rest!.items).toHaveLength(3);
    expect(rest!.size).toBe(14 + 13 + 12);
  });

  test('a category with more money back than spent is left out', () => {
    expect(gather(rows(100, -40)).big.map((r) => r.item)).toEqual([0]);
  });
});

describe('colours', () => {
  test('every icon the user can choose has a colour, and the first categories can be told apart', () => {
    for (const icon of CATEGORY_ICONS) expect(hueOf(icon), icon).toBeTruthy();
    expect(new Set(DEFAULT_CATEGORIES.map((c) => hueOf(c.icon))).size).toBe(DEFAULT_CATEGORIES.length);
    expect(new Set(SOURCES.map((s) => hueOf(s.icon))).size).toBeGreaterThan(4);
  });

  test('something without a name, or an unknown icon from a newer version, still gets one', () => {
    expect(hueOf('clock')).toBe('slate');
    expect(hueOf('from-the-future')).toBe('slate');
  });
});
