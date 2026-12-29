import { describe, expect, test } from 'vitest';
import {
  addDays, addMonths, dayLabel, daysBetween, monthLabel, monthLen, monthOf, now, sooner, toGregorian, toShamsi, weekday, weekdayName,
} from '../src/core/shamsi.ts';

const DAY = 86_400_000;

describe('conversion', () => {
  test('known days', () => {
    expect(toShamsi(2026, 12, 28)).toEqual([1405, 10, 7]);
    expect(toShamsi(2025, 3, 21)).toEqual([1404, 1, 1]);
    expect(toShamsi(2025, 3, 20)).toEqual([1403, 12, 30]);
    expect(toGregorian(1405, 10, 7)).toEqual([2026, 12, 28]);
  });

  test('every day of 1400 to 1450 goes there and back, one day at a time', () => {
    let previous = '';
    for (let t = Date.UTC(2021, 2, 21); t < Date.UTC(2072, 2, 1); t += DAY) {
      const d = new Date(t);
      const g: [number, number, number] = [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()];
      const s = toShamsi(...g);
      expect(toGregorian(...s)).toEqual(g);
      const key = `${s[0]}-${String(s[1]).padStart(2, '0')}-${String(s[2]).padStart(2, '0')}`;
      if (previous) expect(addDays(previous, 1)).toBe(key);
      previous = key;
    }
  });

  test('agrees with the calendar built into the system for the years the app will see', () => {
    const f = new Intl.DateTimeFormat('en-US-u-ca-persian', { timeZone: 'UTC', year: 'numeric', month: 'numeric', day: 'numeric' });
    const wrong: string[] = [];
    for (let t = Date.UTC(2021, 2, 21); t < Date.UTC(2037, 2, 1); t += DAY) {
      const d = new Date(t);
      const part = Object.fromEntries(f.formatToParts(d).map((p) => [p.type, parseInt(p.value, 10)]));
      const s = toShamsi(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
      if (s[0] !== part.year || s[1] !== part.month || s[2] !== part.day) wrong.push(`${d.toISOString().slice(0, 10)} ${s.join('/')}`);
    }
    expect(wrong).toEqual([]);
  });
});

describe('now', () => {
  test('uses Tehran, not the time zone of the device', () => {
    expect(now(new Date('2026-12-28T20:29:00Z'))).toEqual({ day: '1405-10-07', time: '23:59' });
    expect(now(new Date('2026-12-28T20:31:00Z'))).toEqual({ day: '1405-10-08', time: '00:01' });
  });
});

describe('arithmetic', () => {
  test('month of a day', () => expect(monthOf('1405-10-07')).toBe('1405-10'));
  test('month lengths, with leap Esfand', () => {
    expect(monthLen('1405-06')).toBe(31);
    expect(monthLen('1405-07')).toBe(30);
    expect(monthLen('1405-12')).toBe(29);
    expect(monthLen('1403-12')).toBe(30);
    expect(monthLen('1408-12')).toBe(30);
  });
  test('months cross the year', () => {
    expect(addMonths('1405-10', 3)).toBe('1406-01');
    expect(addMonths('1405-01', -1)).toBe('1404-12');
    expect(addMonths('1405-10', 0)).toBe('1405-10');
  });
  test('days between', () => {
    expect(daysBetween('1405-09-30', '1405-10-01')).toBe(1);
    expect(daysBetween('1405-10-07', '1405-10-07')).toBe(0);
    expect(daysBetween('1405-12-29', '1406-01-01')).toBe(1);
  });
  test('weekday, Saturday is 0', () => {
    expect(weekday('1405-10-07')).toBe(2);
    expect(weekdayName('1405-10-07')).toBe('دوشنبه');
    expect(weekdayName('1405-10-11')).toBe('جمعه');
  });
});

describe('labels', () => {
  test('today and yesterday by name, others by date', () => {
    expect(dayLabel('1405-10-07', '1405-10-07')).toBe('امروز');
    expect(dayLabel('1405-10-06', '1405-10-07')).toBe('دیروز');
    expect(dayLabel('1405-10-02', '1405-10-07')).toBe('چهارشنبه، ۲ دی');
    expect(dayLabel('1404-12-28', '1405-10-07')).toBe('پنجشنبه، ۲۸ اسفند ۱۴۰۴');
  });
  test('month label', () => {
    expect(monthLabel('1405-10')).toBe('دی ۱۴۰۵');
  });
});

describe('sooner', () => {
  const day = '1405-10-08';
  test('is one minute earlier', () => {
    expect(sooner({ day, time: '12:30' }, '1405-10-01 08:00')).toEqual({ day, time: '12:29' });
    expect(sooner({ day, time: '12:00' }, '1405-10-01 08:00')).toEqual({ day, time: '11:59' });
  });
  test('goes back to the day before, also over the end of a month', () => {
    expect(sooner({ day, time: '00:00' }, '1405-10-01 08:00')).toEqual({ day: '1405-10-07', time: '23:59' });
    expect(sooner({ day: '1405-10-01', time: '00:00' }, '1405-09-01 08:00')).toEqual({ day: '1405-09-30', time: '23:59' });
  });
  test('never goes back to before something began', () => {
    expect(sooner({ day, time: '12:30' }, `${day} 12:30`)).toEqual({ day, time: '12:30' });
  });
});
