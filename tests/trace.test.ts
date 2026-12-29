import { describe, expect, test } from 'vitest';
import { clean, pathOf } from '../src/core/trace.ts';

describe('what a report says about a movement', () => {
  test('one way is only where it began and where it ended', () => {
    expect(pathOf([844, 600, 300, 90, 47])).toBe('844>47');
  });
  test('a jump back is seen', () => {
    expect(pathOf([844, 600, 300, 420, 200, 47])).toBe('844>300>420>47');
    expect(pathOf([0, 40, 0])).toBe('0>40>0');
  });
  test('nothing that stands still', () => {
    expect(pathOf([47])).toBe('47');
    expect(pathOf([47, 47, 47])).toBe('47');
    expect(pathOf([])).toBe('');
  });
});

describe('what a report says about a mistake', () => {
  test('has neither the words nor the money of the user in it', () => {
    const said = clean('SyntaxError: "ناهار با سارا 1850000" is not valid JSON at index-4f2.js:12:3051');
    expect(said).not.toMatch(/ناهار|سارا|1850000|1851/);
    expect(said).toContain('is not valid JSON');
    expect(said).toContain('index-4f2.js:12');
  });
  test('leaves nothing that is written between quotes', () => {
    expect(clean(`Unexpected token 'h', "hello Sara" is not valid JSON`)).not.toMatch(/hello|Sara/);
    expect(clean('No item with id `4021-77`')).not.toContain('4021');
  });
  test('keeps the words of the code itself', () => {
    expect(clean("TypeError: undefined is not an object (evaluating 'a.shared.parts')")).toContain('a.shared.parts');
  });
});
