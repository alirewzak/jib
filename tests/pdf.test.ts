import { describe, expect, test } from 'vitest';
import { pdfOf } from '../src/core/pdf.ts';
import { wrap } from '../src/core/wrap.ts';

const read = (bytes: Uint8Array): string => Buffer.from(bytes).toString('latin1');
/** Reads a file the way any reader does: from its end, by the table of places. */
function objects(bytes: Uint8Array): string[] {
  const text = read(bytes);
  const table = text.slice(Number(/startxref\n(\d+)\n%%EOF\n$/.exec(text)![1])).split('\n');
  expect(table[0]).toBe('xref');
  const count = Number(table[1]!.split(' ')[1]);
  return table.slice(3, 2 + count).map((row, i) => {
    expect(row).toMatch(/^\d{10} 00000 n $/);
    const from = Number(row.slice(0, 10));
    expect(text.slice(from, from + 12)).toMatch(new RegExp(`^${i + 1} 0 obj\n`));
    return text.slice(from, text.indexOf('\nendobj\n', from));
  });
}

const picture = { jpeg: new Uint8Array([0xff, 0xd8, 0, 10, 13, 40, 41, 92, 200, 0xff, 0xd9]), width: 1179, height: 2556 };
const attached = { name: 'jib.json', data: new TextEncoder().encode('{"متن":"سلام"}') };

describe('a file with the notes', () => {
  test('starts as a PDF, and every object stands where the table says', () => {
    const file = pdfOf([picture, { lines: ['one', 'two'] }], attached);
    expect(read(file).slice(0, 9)).toBe('%PDF-1.7\n');
    const all = objects(file);
    expect(all.filter((o) => o.includes('/Type /Page '))).toHaveLength(2);
    expect(all.some((o) => o.includes('/Type /Pages') && o.includes('/Count 2'))).toBe(true);
    expect(read(file)).toContain('/Root 1 0 R');
  });

  test('gives a picture a page of its own shape and leaves its bytes alone', () => {
    const all = objects(pdfOf([picture], attached));
    const page = all.find((o) => o.includes('/Type /Page '))!;
    const [, width, height] = /\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/.exec(page)!.map(Number);
    expect(height! / width!).toBeCloseTo(2556 / 1179, 2);
    const image = all.find((o) => o.includes('/Subtype /Image'))!;
    expect(image).toContain('/Width 1179 /Height 2556');
    expect(image).toContain(`/Length ${picture.jpeg.length} >>\nstream\n${read(picture.jpeg)}\nendstream`);
  });

  test('writes text so that no sign of it is taken for an order', () => {
    const all = objects(pdfOf([{ lines: ['tap (x) \\ y', 'سلام'] }], attached));
    const text = all.find((o) => o.includes('BT'))!;
    expect(text).toContain('(tap \\(x\\) \\\\ y) Tj');
    expect(text).toContain('(????) Tj');
  });

  test('goes on with another page when one is full, and breaks a line that is too long', () => {
    const all = objects(pdfOf([{ lines: [...Array.from({ length: 200 }, (_, i) => `line ${i}`), 'x'.repeat(250)] }], attached));
    const texts = all.filter((o) => o.includes('BT'));
    expect(texts.length).toBeGreaterThan(2);
    expect(texts.join('').match(/\) Tj/g)).toHaveLength(203);
  });

  test('carries everything once more as data, for whoever repairs the app', () => {
    const file = pdfOf([picture], attached);
    const all = objects(file);
    expect(all.some((o) => o.includes('/Type /EmbeddedFile') && o.includes(read(attached.data)))).toBe(true);
    expect(all[0]).toContain('/EmbeddedFiles');
  });
});

describe('lines of a page', () => {
  /** Every letter is as wide as any other. */
  const measure = (text: string): number => [...text].length;

  test('breaks between words, and keeps the lines of the writer', () => {
    expect(wrap('دکمه را زدم و صفحه پرید\nبعد درست شد', 12, measure)).toEqual(['دکمه را زدم', 'و صفحه پرید', 'بعد درست شد']);
  });
  test('keeps an empty line, and nothing is a line too', () => {
    expect(wrap('الف\n\nب', 10, measure)).toEqual(['الف', '', 'ب']);
    expect(wrap('', 10, measure)).toEqual(['']);
  });
  test('breaks a word that is longer than the line', () => {
    expect(wrap('aaaaaaaaaaaa bb', 5, measure)).toEqual(['aaaaa', 'aaaaa', 'aa bb']);
  });
});
