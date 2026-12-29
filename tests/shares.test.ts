import { describe, expect, test } from 'vitest';
import { hueOf, lightsOf } from '../src/app/hues.ts';
import { CATEGORY_ICONS } from '../src/app/shapes.ts';
import { DEFAULT_CATEGORIES, SOURCES } from '../src/core/model.ts';
import { gather } from '../src/core/shares.ts';

const rows = (...sizes: number[]) => sizes.map((size, item) => ({ item, size }));

describe('the biggest first, the others together', () => {
  test('four stand on their own, and nothing is lost', () => {
    const { big, rest, whole } = gather(rows(500, 300, 20, 100, 10, 30));
    expect(big.map((r) => r.item)).toEqual([0, 1, 3, 5]);
    expect(rest.map((r) => r.item)).toEqual([2, 4]);
    expect(whole).toBe(960);
  });

  test('a single one that would be left stays too, because putting it away would only hide its name', () => {
    const { big, rest } = gather(rows(500, 300, 10, 20, 5));
    expect(big).toHaveLength(5);
    expect(rest).toEqual([]);
  });

  test('a category with more money back than spent is left out', () => {
    const { big, whole } = gather(rows(100, -40, 0));
    expect(big.map((r) => r.item)).toEqual([0]);
    expect(whole).toBe(100);
  });

  test('nothing gives nothing', () => {
    expect(gather([])).toEqual({ big: [], rest: [], whole: 0 });
  });
});

describe('colours', () => {
  test('every picture the user can choose has one, and the first categories can be told apart', () => {
    for (const icon of CATEGORY_ICONS) expect(hueOf(icon), icon).toBeTruthy();
    expect(new Set(DEFAULT_CATEGORIES.map((c) => hueOf(c.icon))).size).toBe(DEFAULT_CATEGORIES.length);
    expect(new Set(SOURCES.map((s) => hueOf(s.icon))).size).toBeGreaterThan(4);
  });

  test('something without a name, or a picture from a newer version, still gets one', () => {
    expect(hueOf('clock')).toBe('slate');
    expect(hueOf('from-the-future')).toBe('slate');
  });

  test('the light of a month has the colours of what took the most, the biggest first', () => {
    expect(lightsOf(['lime', 'orange', 'pink', 'slate', 'brown', 'teal', 'cyan'])).toEqual(['lime', 'orange', 'pink', 'teal', 'cyan']);
  });

  test('there are always five different lights, and none of them is dull', () => {
    for (const month of [[], ['slate'], ['orange', 'orange'], ['brown', 'denim'], ['gold', 'red', 'coral', 'sky', 'green', 'lime']] as const) {
      const lights = lightsOf(month);
      expect(new Set(lights).size).toBe(5);
      expect(lights).not.toContain('slate');
      expect(lights).not.toContain('brown');
    }
    expect(lightsOf(['brown', 'denim'])[0]).toBe('denim');
  });
});
