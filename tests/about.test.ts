import { describe, expect, test } from 'vitest';
import { ABOUT, type About } from '../src/app/about.ts';
import { SHAPES } from '../src/app/shapes.ts';

const all: [string, About][] = Object.entries(ABOUT);
const long = (text: string): number => [...text].length;

describe('what every part of the app says about itself', () => {
  test.each(all)('%s is short enough to be read', (_, { text, parts = [] }) => {
    expect(long(text)).toBeGreaterThan(40);
    expect(long(text)).toBeLessThanOrEqual(190);
    expect(parts.length).toBeLessThanOrEqual(4);
    for (const [, about] of parts) expect(long(about)).toBeLessThanOrEqual(78);
  });

  test.each(all)('%s is in Persian only, and in whole sentences', (_, { name, text, parts = [] }) => {
    for (const said of [name, text, ...parts.map(([, about]) => about)]) {
      expect(said).not.toMatch(/[A-Za-z0-9]/);
      // The letters of Arabic look the same, but are not found when somebody looks for the word.
      expect(said).not.toMatch(/[يكة]/);
      expect(said).toMatch(/^[«آ-ی]/);
      expect(said).toBe(said.trim());
    }
    for (const said of [text, ...parts.map(([, about]) => about)]) expect(said).toMatch(/[.؟]$/);
  });

  test.each(all)('%s only shows pictures that exist', (_, { parts = [] }) => {
    for (const [icon] of parts) expect(SHAPES).toHaveProperty(icon);
  });

  test('no two parts have the same name', () => {
    const names = all.map(([, { name }]) => name);
    expect(new Set(names).size).toBe(names.length);
  });
});
