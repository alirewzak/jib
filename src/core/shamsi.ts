import { fa } from './digits.ts';

/** A Shamsi day as `YYYY-MM-DD`. Text order is time order. */
export type Day = string;
/** A Shamsi month as `YYYY-MM`. */
export type Month = string;

const MONTHS = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
const WEEKDAYS = ['شنبه', 'یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه'];
const MS = 86_400_000;

// Leap years repeat every 33 years; this matches the official calendar far beyond the years used here.
const LEAP = new Set([1, 5, 9, 13, 17, 22, 26, 30]);
const isLeap = (y: number): boolean => LEAP.has(y % 33);
const yearLen = (y: number): number => (isLeap(y) ? 366 : 365);

const ANCHOR_YEAR = 1404;
const starts = new Map<number, number>([[ANCHOR_YEAR, Date.UTC(2025, 2, 21) / MS]]);

/** Number of days from 1970-01-01 to the first of Farvardin. */
function yearStart(y: number): number {
  let n = starts.get(y);
  if (n === undefined) {
    n = y > ANCHOR_YEAR ? yearStart(y - 1) + yearLen(y - 1) : yearStart(y + 1) - yearLen(y);
    starts.set(y, n);
  }
  return n;
}

const pad = (n: number): string => String(n).padStart(2, '0');
const parts = (key: string): number[] => key.split('-').map(Number);
const beforeMonth = (m: number): number => (m <= 7 ? (m - 1) * 31 : 186 + (m - 7) * 30);

function toNumber(y: number, m: number, d: number): number {
  return yearStart(y) + beforeMonth(m) + d - 1;
}

function fromNumber(n: number): [number, number, number] {
  let y = new Date(n * MS).getUTCFullYear() - 621;
  if (n < yearStart(y)) y--;
  const k = n - yearStart(y);
  return k < 186 ? [y, Math.floor(k / 31) + 1, (k % 31) + 1] : [y, Math.floor((k - 186) / 30) + 7, ((k - 186) % 30) + 1];
}

const numberOf = (day: Day): number => {
  const [y, m, d] = parts(day);
  return toNumber(y!, m!, d!);
};
const dayFrom = (n: number): Day => {
  const [y, m, d] = fromNumber(n);
  return `${y}-${pad(m)}-${pad(d)}`;
};

export const toShamsi = (gy: number, gm: number, gd: number): [number, number, number] => fromNumber(Date.UTC(gy, gm - 1, gd) / MS);

export function toGregorian(y: number, m: number, d: number): [number, number, number] {
  const g = new Date(toNumber(y, m, d) * MS);
  return [g.getUTCFullYear(), g.getUTCMonth() + 1, g.getUTCDate()];
}

const tehran = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Tehran', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

/** The day and time in Tehran, whatever the device is set to. */
export function now(at: Date = new Date()): Moment {
  const p = Object.fromEntries(tehran.formatToParts(at).map((x) => [x.type, x.value]));
  const [y, m, d] = toShamsi(Number(p.year), Number(p.month), Number(p.day));
  return { day: `${y}-${pad(m)}-${pad(d)}`, time: `${p.hour}:${p.minute}` };
}

export interface Moment { day: Day; time: string }

const FIRST_DAY = '1400-01-01';
/** There are only so many days, and each of them is asked for thousands of times. */
const minuteAt = new Map<Day, number>();
/** Moments in a row of minutes, so that they can be compared. */
export function minuteOf({ day, time }: Moment): number {
  let start = minuteAt.get(day);
  if (start === undefined) minuteAt.set(day, start = daysBetween(FIRST_DAY, day) * 1_440);
  return start + Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
}

export const monthOf = (day: Day): Month => day.slice(0, 7);

export function monthLen(month: Month): number {
  const [y, m] = parts(month);
  return m! <= 6 ? 31 : m! <= 11 || isLeap(y!) ? 30 : 29;
}

export function addMonths(month: Month, count: number): Month {
  const [y, m] = parts(month);
  const n = y! * 12 + m! - 1 + count;
  return `${Math.floor(n / 12)}-${pad((n % 12) + 1)}`;
}

export const addDays = (day: Day, count: number): Day => dayFrom(numberOf(day) + count);
export const daysBetween = (from: Day, to: Day): number => numberOf(to) - numberOf(from);

/** One minute earlier, but not before `first`, which is written as `YYYY-MM-DD HH:mm`. */
export function sooner({ day, time }: Moment, first: string): Moment {
  const minute = Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)) - 1;
  const at = minute < 0 ? { day: addDays(day, -1), time: '23:59' } : { day, time: `${pad(Math.floor(minute / 60))}:${pad(minute % 60)}` };
  return `${at.day} ${at.time}` < first ? { day, time } : at;
}

/** Saturday is 0. */
export const weekday = (day: Day): number => (numberOf(day) + 5) % 7;
export const weekdayName = (day: Day): string => WEEKDAYS[weekday(day)]!;

export const monthName = (month: Month): string => MONTHS[parts(month)[1]! - 1]!;
export const monthLabel = (month: Month): string => `${monthName(month)} ${fa(month.slice(0, 4))}`;

/** ۷ دی, with the year when it is not this year. */
export function shortDay(day: Day, today: Day): string {
  const year = day.slice(0, 4);
  return `${fa(parts(day)[2]!)} ${monthName(monthOf(day))}${year === today.slice(0, 4) ? '' : ` ${fa(year)}`}`;
}

export function dayLabel(day: Day, today: Day): string {
  const gap = daysBetween(day, today);
  if (gap === 0) return 'امروز';
  if (gap === 1) return 'دیروز';
  return `${weekdayName(day)}، ${shortDay(day, today)}`;
}
