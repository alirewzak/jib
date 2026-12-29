import { en } from './digits.ts';
import { changeIn, isUnnamed, momentIn, sortNewest } from './ledger.ts';
import { type Account, type Category, type Feed, MISC_ID, type Place, type Shape, type Txn } from './model.ts';
import type { Rial } from './money.ts';
import { addDays, type Day, minuteOf, type Moment, monthLen, monthName, sooner, toShamsi } from './shamsi.ts';
import { hasHour, isTyped, NO_HOUR, partsOf } from './typed.ts';

/*
  Every bank writes its messages in its own way, so nothing here is made for one of them. A message is read as numbers with
  words around them, and the words say what each number is. What they do not say, the user shows once, and it is learned.
*/

type Way = 'in' | 'out';

/** A number where it stands in the text as it was written. */
export interface Spot {
  from: number;
  to: number;
  text: string;
  /** What it is worth if it is an amount or what is left. Null when it can be neither. */
  rial: Rial | null;
}

export interface Reading {
  way: Way | null;
  amount: Rial | null;
  balance: Rial | null;
  /** The number that stands for the account. */
  mark: string | null;
  /** The amount is a fee of the bank itself. */
  fee: boolean;
  day: Day | null;
  time: string | null;
  /** All numbers but the day and the time, and which of them was taken for what. */
  spots: Spot[];
  at: { amount: number | null; balance: number | null; mark: number | null };
  /** The name at the top. */
  brand: string | null;
  /** How the message is built, without what changes from one to the next. */
  frame: string;
}

const NOTHING: Reading = {
  way: null, amount: null, balance: null, mark: null, fee: false, day: null, time: null, spots: [], at: { amount: null, balance: null, mark: null }, brand: null, frame: '',
};

/* ---- One spelling ---- */

const SAME: Record<string, string> = { ي: 'ی', ى: 'ی', ئ: 'ی', ك: 'ک', أ: 'ا', إ: 'ا', ؤ: 'و', ة: 'ه' };
/** Stands where the text has a mark that is not seen and only turns the writing. */
const UNSEEN = '\u200b';

/** One spelling, letter for letter: a place in it is the same place in the text as it was written. */
const even = (text: string): string =>
  en(text)
    .replace(/[يىئكأإؤة]/g, (c) => SAME[c]!)
    .replace(/[\u200b\u200d-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, UNSEEN)
    .replace(/[^\S\n]|\u200c/g, ' ');

/**
 * The same for reading: without strokes that only stretch a word, and with a star for every covered digit. The key of a message is made
 * without this, because it is stored.
 */
const forReading = (text: string): string => even(text).replaceAll('\u0640', UNSEEN).replace(/(?<=\d)[x×•]{2,}(?=\d)/gi, (c) => '*'.repeat(c.length));

const words = (part: string): string => part.replaceAll(UNSEEN, '').replace(/\s+/g, ' ').trim();
const LETTER = /\p{L}/u;

/* ---- What the words say ---- */

/** Short words also stand inside longer ones, so they count only when they stand alone. */
const alone = (list: string): string => `(?<!\\p{L})(?:${list})(?!\\p{L})`;
const YOURS = '(?:حساب|کارت|سپرده)(?: \\S+)? شما(?!\\p{L})';
/** These say it by themselves; the plain ones count only when none of these is there. */
const STRONG = new RegExp(`(?<in>واریز|(?<!باز)نشست|بستانکار|(?<!قابل )برگشت|بازگشت|اصلاحیه|به ${YOURS})|(?<out>(?<!قابل )برداشت|پرید|بدهکار|${alone('کسر')}|از ${YOURS})`, 'u');
const PLAIN = new RegExp(`(?<in>دریافت|${alone('سود|یارانه')})|(?<out>خرید|پرداخت|انتقال از|انتقالی|کارمزد|${alone('قبض|شارژ|چک|قسط')})`, 'u');
/** Nothing moved, whatever else the message says. */
const FAILED = /نا ?موفق|انجام نشد|لغو شد|کافی نیست|کافی نبود(?!ن)|عدم موجودی|کسری موجودی|چک برگشت|برگشت چک/;
/** A bill or a reminder: money may move later. When the message also tells what is left, it has moved. */
const LATER = /سررسید|یاد[آا]وری|مهلت|خواهد شد|معوق|بدهی|صادر شد|صیاد|چک.{0,60}ثبت|(?:جهت|برای) (?:پرداخت|واریز)|(?:پرداخت|واریز) (?:کنید|نمایید|فرمایید)|قابل پرداخت/;

/** The word for a fee, unless it only says that the fee is part of the amount, or that there is none. */
const OF_FEE = /(?<!(?<!\p{L})(?:با|و|بدون|شامل|احتساب|همراه|بعلاوه) )کارمزد/u;
const FOR_FEE = /(?:بابت|برای|جهت) کارمزد/;
/** These tell that money moved, but not where to. */
const TRANSFER = 'انتقال|حواله|پایا|ساتنا';
const TRANSFERS = new RegExp(TRANSFER);

const BALANCE = '(?<!از )(?:باقی ?مانده|مانده|موجودی|قابل برداشت)(?: (?:جدید|فعلی|کل|نهایی|قابل برداشت|حساب|کارت|سپرده|کیف پول|اعتبار|شما|پس از \\S+|بعد از \\S+))*';
/** Numbers that only name something. */
const NAMING = 'پیگیری|رهگیری|ارجاع|مرجع|سند|پایانه|ترمینال|پذیرنده|کارت ?خوان|شعبه|فیش|سریال|شناسه|تلفن|موبایل|همراه|پشتیبانی|سفارش|شماره چک|چک شماره|شماره قبض';
const OTHER = `${NAMING}|${alone('کد')}`;
const IS_BALANCE = new RegExp(BALANCE, 'u');
type Kind = 'balance' | 'other' | 'mark' | 'amount';
const KEYS = new RegExp(`(?<balance>${BALANCE})|(?<other>${OTHER})|(?<mark>حساب|کارت|سپرده|شماره|شبا)|(?<amount>مبلغ|${STRONG.source.replace(/\?<(in|out)>/g, '?:')}|${PLAIN.source.replace(/\?<(in|out)>/g, '?:')})`, 'gu');

const wayIn = (re: RegExp, part: string): Way | null => {
  const found = re.exec(part);
  return found ? (found.groups!.in ? 'in' : 'out') : null;
};

/** What is left, with a sum behind it. "Two minutes are left" is something else. */
const HAS_BALANCE = new RegExp(`${BALANCE}[^\\d]{0,20}(?:\\d{1,3}(?:[,٬،]\\d{3})+|\\d{5,}|\\d+ ?(?:ریال|تومان)|0(?!\\d))`, 'u');

const GROUPED = '\\d{1,3}(?:[,٬،]\\d{3})+';
/** A sum with a sign right beside it. Only what has already gone or come is written like that. */
const HAS_SIGN = new RegExp(`(?:^|[\\s:])[+\\-−–]${GROUPED}(?!\\d)|(?<![\\d,٬،])${GROUPED}[+\\-−–](?!\\d)`);

/** What a password is called. */
const CODE = '(?:(?<!\\p{L})(?:رمز(?! ?ارز|ینه)|کلمه(?: ی)? عبور|گذر ?واژه|پسورد|کد (?:تایید|ورود|فعال|یک ?بار|امنیتی|احراز|عبور|اعتبار ?سنجی))|\\b(?:otp|pin|(?:your|login|security) code)\\b|one.?time|verification|pass(?:word|code))';
const SECRET = new RegExp(CODE, 'iu');
/** "Do not give it to anybody." */
const WARNS = /محرمانه|(?:به|در اختیار) ?(?:هیچ ?کس|کسی|دیگری|دیگران|سایرین|افراد)[^\n]{0,20}(?:ندهید|نگویید|نگذارید|نکنید|نفرستید)/;
const BARE = new RegExp(`${alone('کد')}(?: شما)? ?:? ?\\d{4,8}(?![\\d,٬،])`, 'u');
/** Between the word for a password and a number: what says that the number is something else. */
const NOT_CODE = new RegExp(`مبلغ|حساب|کارت|سپرده|شماره|شبا|${BALANCE}|(?!همراه ?بانک)(?:${NAMING})|(?:^|\\s)(?:از|به) ?:?$`, 'u');

/** Whether a number in a message that speaks of a password is that password. `nameless` tells that it may also stand without any word beside it. */
function isCode(t: Token, nameless: boolean): boolean {
  if (!/^\d{4,8}$/.test(t.raw) || t.unit || t.sign) return false;
  const parts = t.label.split(SECRET);
  if (parts.length > 1) return !NOT_CODE.test(parts.at(-1)!);
  if ([...t.label.matchAll(KEYS)].at(-1)?.[0] === 'کد') return true;
  // Four digits may as well be the last ones of a card.
  return t.kind === null && t.raw.length > 4 && nameless;
}

/** One-time passwords are never looked at any further. A purchase may speak of one too, but then the password itself is not in it. */
function isSecret(text: string): boolean {
  const s = forReading(text).replaceAll(UNSEEN, '');
  const [named, warned] = [SECRET.test(s), WARNS.test(s)];
  const moved = HAS_BALANCE.test(s) || HAS_SIGN.test(s);
  if (!moved && (named || (BARE.test(s) && !STRONG.test(s) && !PLAIN.test(s)))) return true;
  return (named || warned) && parse(text).tokens.some((t) => isCode(t, named || !moved));
}

/* ---- Days and times ---- */

const NOT_INSIDE = '(?<![\\d*./\\-])(?<!\\d[,٬،])';
/** Not the start of a longer number, such as that of an account. A time may follow. */
const ENDS = '(?![\\d*])(?![./\\-]\\d+(?!\\d*:))';
const CLOCK = '(?:[01]?\\d|2[0-3]):[0-5]\\d(?::[0-5]\\d)?(?![\\d:])';
/** Not in the middle of another one. The colon of a word may stand right before it. */
const NO_CLOCK = '(?<!\\d)(?<!\\d:)';
const BESIDE = '[\\s\\-_،,]{1,3}';
const MONTHS = Array.from({ length: 12 }, (_, i) => monthName(`1400-${i + 1}`));
const DAYS = [
  // 1405/10/02, 05/10/02 and 2026/12/23
  new RegExp(`${NOT_INSIDE}(?<all>(?<y>1[34]\\d\\d|20\\d\\d|\\d\\d)([/.\\-])(?<m>\\d\\d?)\\3(?<d>\\d\\d?))${ENDS}`, 'g'),
  // 02/10/1405 and 23/12/2026
  new RegExp(`${NOT_INSIDE}(?<all>(?<d>\\d\\d?)([/.\\-])(?<m>\\d\\d?)\\3(?<y>1[34]\\d\\d|20\\d\\d))${ENDS}`, 'g'),
  // 1002-16:25, 051002-16:25 and 14051002-16:25
  new RegExp(`${NOT_INSIDE}(?<all>(?<y>1[34]\\d\\d|\\d\\d)?(?<m>\\d\\d)(?<d>\\d\\d))(?=${BESIDE}${CLOCK})`, 'g'),
  // 14051002 alone on its line
  /(?:^|\n|تاریخ:? ?)[ \u200b]*(?<all>(?<y>1[34]\d\d)(?<m>\d\d)(?<d>\d\d))(?=[ \u200b]*(?:\n|$))/g,
  // 10/02 16:25 and 16:25 10/02
  new RegExp(`${NOT_INSIDE}(?<all>(?<m>\\d\\d?)[/.\\-](?<d>\\d\\d?))(?=${BESIDE}(?:ساعت:? ?)?${CLOCK})`, 'g'),
  new RegExp(`${NO_CLOCK}${CLOCK}${BESIDE}(?<all>(?<m>\\d\\d?)[/.\\-](?<d>\\d\\d?))${ENDS}`, 'g'),
  // 5 دی 1405
  new RegExp(`${NOT_INSIDE}(?<all>(?<d>\\d\\d?) (?<name>${MONTHS.join('|')})(?!\\p{L})(?: ?ماه(?!\\p{L}))?(?:[ ،,]{1,3}(?<y>1[34]\\d\\d|\\d\\d)(?![\\d*:]|[,٬،./\\-]\\d))?)`, 'gu'),
];
const TIME = new RegExp(`${NO_CLOCK}${CLOCK}`, 'g');
const ACCOUNT_BEFORE = /(?:حساب|کارت|سپرده|شماره|شبا)[^\p{L}\d]{0,4}$/u;
const NAMED_BEFORE = new RegExp(`(?:${KEYS.source})[^\\p{L}\\d\\n]{0,4}$`, 'u');

const pad = (n: string | number): string => String(n).padStart(2, '0');

/** Two digits stand for one of so many last years. */
const OLDEST = 20;

/** A day without its year is the last one that has been. Tomorrow still counts, because clocks differ. */
function dayOf(date: { y?: string; m: string; d: string }, today: Day): Day | null {
  const last = addDays(today, 1);
  const thisYear = Number(today.slice(0, 4));
  if (date.y?.startsWith('20') && date.y.length === 4) {
    const day = toShamsi(Number(date.y), Number(date.m), Number(date.d)).map(pad).join('-');
    return day <= last ? day : null;
  }
  const inYear = (year: number): Day | null => {
    const month = `${year}-${pad(date.m)}`;
    const day = `${month}-${pad(date.d)}`;
    return Number(date.d) <= monthLen(month) && day <= last ? day : null;
  };
  if (date.y?.length === 4) return inYear(Number(date.y));
  if (date.y) {
    const year = thisYear - (thisYear % 100) + Number(date.y);
    const last = year > thisYear + 1 ? year - 100 : year;
    // Too long ago for a message: whoever wrote this means something else by it.
    return last < thisYear - OLDEST ? null : inYear(last);
  }
  // The 30th of the last month comes only every few years.
  for (let back = 0; back < 6; back++) {
    const day = inYear(thisYear - back);
    if (day) return day;
  }
  return null;
}

/* ---- Numbers ---- */

/** "2 million and 500 thousand" is one number. The last part has its scale behind it, like every other number. */
const IN_PARTS = /(\d+) ?(میلیارد|میلیون) و ?/g;
const NUMBER = /(?<!\d)(?:\d+ ?(?:میلیارد|میلیون) و ?){1,2}\d+(?= ?(?:میلیون|هزار))|\d{1,3}(?:[,٬،]\d{3})+(?:[./]\d\d?)?(?![\d*])|IR ?\d\d(?: ?\d{4}){5} ?\d\d|[\d*]{4}(?:[ -][\d*]{4}){3,}|\**\d+(?:[*.\-/٫]+\d+)*/gi;
const SCALE: Record<string, number> = { هزار: 1e3, میلیون: 1e6, میلیارد: 1e9 };
const UNIT = /^[ \u200b]*[+\-−–]?[ \u200b]*(?:(هزار|میلیون|میلیارد)[ \u200b]*)?(ریال|﷼|تومان|تومن)?/;
/** Groups of three that are cut with something else than a comma. The number of an account can look the same. */
const OTHER_GROUPS = /^\d{1,3}(?:([./٫])\d{3})(?:\1\d{3})*$/;
const NO_MONEY = /^[ \u200b]*(?:درصد|٪|%|امتیاز|سهم)/;

interface Token extends Omit<Spot, 'rial'> {
  /** The same with Latin digits. */
  raw: string;
  sign: '+' | '-' | '';
  /** How much it is, before the unit. Null for a number that only names something, as far as one can see. */
  worth: number | null;
  /** The same if the user says that it is money. Null when it cannot be. */
  could: number | null;
  unit: 'rial' | 'toman' | null;
  grouped: boolean;
  /** The words that lead to it, from the line above when it stands alone, and those behind it. */
  label: string;
  alone: boolean;
  /** All words since the number before it. */
  lead: string;
  tail: string;
  kind: Kind | null;
  place: Place;
}

interface Parsed {
  /** The whole text in one line. */
  flat: string;
  tokens: Token[];
  dates: { y?: string; m: string; d: string }[];
  time: string | null;
  brand: string | null;
  frame: string;
}

const GREETING = /گرامی|عزیز|محترم|سلام|درود/;
const TITLE = new RegExp(alone(`${TRANSFER}|تراکنش|عملیات|مبلغ`), 'u');

/** The first line, when it is a name and does not already tell something. */
function brandOf(line: string): string | null {
  const name = line.replace(/^[\s*«»:؛;.،,\-_"'()[\]]+|[\s*«»:؛;.،,\-_"'()[\]]+$/g, '');
  const tells = [/\d/, GREETING, TITLE, IS_BALANCE, STRONG, PLAIN].some((re) => re.test(name));
  return LETTER.test(name) && name.length <= 40 && !tells ? name : null;
}

/** No sum is larger, as in the fields where the user types one. */
const MOST = 99_999_999_999_990;

function worthOf(raw: string, scale: number): number | null {
  const parts = [...raw.matchAll(IN_PARTS)];
  if (parts.length) return parts.reduce((sum, [, much, by]) => sum + Number(much) * SCALE[by!]!, Number(/\d+$/.exec(raw)![0]) * scale);
  if (/[,٬،]/.test(raw)) {
    const worth = Number(raw.replace(/[./]\d\d?$/, '').replace(/\D/g, '')) * scale;
    return worth <= MOST ? worth : null;
  }
  if (scale > 1 && /^\d+[.٫/]\d+$/.test(raw)) return Math.round(Number(raw.replace(/[٫/]/, '.')) * scale);
  return /^(?:0|[1-9]\d{0,12})$/.test(raw) ? Number(raw) * scale : null;
}

/** The sign of a number, and how far the number reaches with it. A dash in the middle of a line is `loose`: it may only join the words. */
function signOf(s: string, from: number, to: number): { sign: Token['sign']; loose: boolean; from: number; to: number } {
  const [ahead, behind] = [s.slice(0, from), s.slice(to)];
  const lead = /(?:^|[\s:(\u200b])([+\-−–]\u200b*)$/.exec(ahead)?.[1] ?? /(\+\u200b*)$/.exec(ahead)?.[1] ?? /(?:^|[\n:])[ \u200b]*([+\-−–] \u200b*)$/.exec(ahead)?.[1];
  if (lead) return { sign: lead[0] === '+' ? '+' : '-', loose: /\p{L}[ \u200b]*$/u.test(ahead.slice(0, -lead.length)), from: from - lead.length, to };
  const trail = /^(\u200b*[+\-−–])(?!\d)/.exec(behind)?.[1] ?? /^([ \u200b]*(?:ریال|تومان)?[ \u200b]*[+\-−–])[ \u200b]*(?:\n|$)/.exec(behind)?.[1];
  if (trail) return { sign: trail.endsWith('+') ? '+' : '-', loose: /^[^\n]*\p{L}/u.test(behind.slice(trail.length)), from, to: to + trail.length };
  return { sign: '', loose: false, from, to };
}

const LONGEST_BEFORE = 24;
const LONGEST_AFTER = 16;

function parse(text: string): Parsed {
  const s = forReading(text);
  let rest = s;
  const cut: { from: number; to: number }[] = [];
  const take = (from: number, to: number): void => {
    cut.push({ from, to });
    rest = `${rest.slice(0, from)}${'\u0001'.repeat(to - from)}${rest.slice(to)}`;
  };

  const dates: (Parsed['dates'][number] & { from: number })[] = [];
  for (const re of DAYS) {
    for (const found of s.matchAll(re)) {
      const { all, y, name, d, m = String(MONTHS.indexOf(name!) + 1) } = found.groups as { all: string; y?: string; m?: string; name?: string; d: string };
      const from = found.index + found[0].lastIndexOf(all);
      const to = from + all.length;
      if (!Number(m) || Number(m) > 12 || !Number(d) || Number(d) > 31 || cut.some((c) => from < c.to && to > c.from)) continue;
      // Digits without anything between them may also be the account or the amount.
      const [ahead, digits] = [s.slice(0, from), /^\d+$/.test(all)];
      if ((digits || (y?.length !== 4 && !name)) && ACCOUNT_BEFORE.test(ahead)) continue;
      if (digits && !/^ ?[-_]/.test(s.slice(to)) && NAMED_BEFORE.test(ahead)) continue;
      take(from, to);
      dates.push({ from, m, d, ...(y ? { y } : {}) });
    }
  }
  dates.sort((a, b) => a.from - b.from);
  let time: string | null = null;
  for (const found of s.matchAll(TIME)) {
    if (rest[found.index] === '\u0001') continue;
    take(found.index, found.index + found[0].length);
    const [hour, minute] = found[0].split(':');
    time ??= `${pad(hour!)}:${minute}`;
  }

  const numbers = [...rest.matchAll(NUMBER)].filter((found) => /\d/.test(found[0])).map((found) => {
    const [from, to] = [found.index, found.index + found[0].length];
    return { from, to, raw: found[0], wide: signOf(s, from, to) };
  });
  const all = [...numbers, ...cut.map((c) => ({ ...c, raw: null, wide: { sign: '' as const, loose: false, ...c } }))].sort((a, b) => a.from - b.from);

  // The text with every number as one sign, to see later whether the same words stand around another number.
  const tidy = (part: string): string => part.replaceAll(UNSEEN, '').replace(/ *\n\s*/g, '\n').replace(/ +/g, ' ');
  let mask = '';
  let end = 0;
  const places = all.map(({ wide }) => {
    mask += tidy(s.slice(end, wide.from));
    const at = mask.length;
    mask += '#';
    end = wide.to;
    return at;
  });
  mask += tidy(s.slice(end));

  const tokens: Token[] = [];
  const frame: string[] = [];
  all.forEach(({ from, to, raw, wide }, i) => {
    const line = s.lastIndexOf('\n', from - 1) + 1;
    const before = all[i - 1]?.wide.to ?? 0;
    const next = all[i + 1]?.wide.from ?? s.length;
    const lineEnd = s.indexOf('\n', to) < 0 ? s.length : s.indexOf('\n', to);
    let label = words(s.slice(Math.max(line, before), wide.from));
    const alone = !LETTER.test(label);
    if (alone && before <= line) {
      const above = s.slice(0, line).split('\n').map(words).filter(Boolean).at(-1) ?? '';
      if (!/\d/.test(above)) label = above;
    }
    const gap = i === 0 ? '' : s.slice(before, from).includes('\n') ? '|' : ' ';
    if (raw === null) return void frame.push(`${gap}${s.slice(from, to).replace(/\d+/g, '0')}`);

    const [, scale, unit] = UNIT.exec(s.slice(to))!;
    const grouped = /[,٬،]/.test(raw);
    const key = [...label.matchAll(KEYS)].at(-1);
    const worth = NO_MONEY.test(s.slice(to)) ? null : worthOf(raw, SCALE[scale ?? ''] ?? 1);
    const token: Token = {
      from, to, text: text.slice(from, to), raw, grouped, label, alone, lead: words(s.slice(before, wide.from)),
      sign: wide.sign === '-' && wide.loose && wayIn(STRONG, label) === 'in' ? '' : wide.sign,
      worth,
      could: worth ?? (OTHER_GROUPS.test(raw) ? Number(raw.replace(/\D/g, '')) : null),
      unit: unit ? (unit.startsWith('توم') ? 'toman' : 'rial') : /\( ?تومان ?\) ?:?$/.test(label) ? 'toman' : null,
      tail: words(s.slice(to, Math.min(next, lineEnd))),
      kind: key ? (Object.entries(key.groups!).find(([, v]) => v !== undefined)![0] as Kind) : null,
      place: { before: mask.slice(Math.max(0, places[i]! - LONGEST_BEFORE), places[i]), after: mask.slice(places[i]! + 1, places[i]! + 1 + LONGEST_AFTER) },
    };
    if (token.worth === null && token.could !== null && token.kind !== 'mark' && token.kind !== 'other' && (token.unit || token.sign || token.kind)) {
      [token.worth, token.grouped] = [token.could, true];
    }
    const plain = !token.grouped && !token.unit && !token.sign;
    // "From" or "to" right before a number: that is an account, whatever was said before.
    if (plain && raw.replace(/\D/g, '').length > 3 && /(?:^|\s)(?:از|به) ?:?$/.test(label)) token.kind = 'mark';
    // "The balance of account 1234: 900,000"
    const last = tokens.at(-1);
    if (last?.kind === 'balance' && !last.grouped && !last.unit && before > line && alone && token.worth !== null) [last.kind, token.kind] = ['mark', 'balance'];
    tokens.push(token);

    // What happened changes from one message to the next, and sometimes only the sign tells it.
    const names = key && (!key.groups!.amount || key[0] === 'مبلغ');
    const word = names ? key[0] : key || token.sign || TRANSFERS.test(label) ? '±' : '';
    frame.push(`${gap}${word}${label.endsWith(':') ? ':' : ''}#${unit ?? ''}`);
  });
  return { flat: words(s), tokens, dates, time, brand: brandOf(words(s.trim().split('\n')[0]!)), frame: frame.join('') };
}

/* ---- Which number is what ---- */

/** Less than this is not a sum of money, unless something says so. In rial. */
const LEAST = 1_000;

/** Whether a number can be a sum that came or went. */
function isMoney(t: Token): boolean {
  if (!t.worth || t.kind === 'balance') return false;
  return t.grouped || t.unit !== null || t.sign !== '' || (t.kind !== 'other' && t.kind !== 'mark' && t.worth >= LEAST);
}

/** The number that is most like the amount. The first one, when several are alike. */
function guessAmount(tokens: readonly Token[]): Token | undefined {
  let best: Token | undefined;
  let most = 0;
  for (const t of tokens.filter(isMoney)) {
    const about = (t.sign ? 4 : 0) + (t.kind === 'amount' ? 3 : 0) + (t.unit ? 2 : 0) + (t.grouped ? 1 : 0)
      + (STRONG.test(t.tail) || PLAIN.test(t.tail) ? 1 : 0);
    // A fee or a discount comes with an amount. It is the amount only when there is no other.
    const likely = /کارمزد|مالیات|تخفیف/.test(t.label) ? about / 100 : about;
    if (likely > most) [best, most] = [t, likely];
  }
  return best;
}

/** The side of a transfer that a number stands for: "from account", "to card". */
const SIDE = /(?:^|\s)(از|به)(?: (?:شماره )?(?:حساب|کارت|سپرده|شبا)(?: شماره)?)?[^\p{L}]*$/u;

/** The number of the user's own account. In a transfer that is the one the money leaves, or the one it arrives in. */
function guessMark(tokens: readonly Token[], way: Way | null): Token | undefined {
  const own = way === 'in' ? 'به' : 'از';
  let best: Token | undefined;
  let most = 0;
  for (const t of tokens) {
    const digits = t.raw.replace(/\D/g, '');
    // Covered digits, or a zero at the start: no amount looks like that.
    const kind = t.kind !== 'other' && (t.raw.includes('*') || (t.kind === 'amount' && t.worth === null && digits.length > 7)) ? 'mark' : t.kind;
    // Eleven digits with 09 at the start are a phone.
    if (t.grouped || t.unit || t.sign || digits.length < 3 || /^09\d{9}$/.test(t.raw) || (kind && kind !== 'mark')) continue;
    const side = SIDE.exec(t.label)?.[1];
    // The other side of the transfer. It may well be another account of the user.
    if (way && side && side !== own) continue;
    // Without any word it has to look like the number of an account.
    const likely = kind ? (side === own ? 4 : side ? 2 : 3) : t.alone && (t.worth === null || digits.length > 7) ? 1 : 0;
    if (likely > most) [best, most] = [t, likely];
  }
  return best;
}

function shared(a: string, b: string, fromEnd: boolean): number {
  const most = Math.min(a.length, b.length);
  let i = 0;
  while (i < most && (fromEnd ? a.at(-1 - i) === b.at(-1 - i) : a[i] === b[i])) i++;
  return i;
}

/** So many letters behind a number are enough to know it by; a unit alone is not. */
const ENOUGH = 10;

/**
 * The number with the same words around it as the one the user has shown. At least the word next to it has to be the same,
 * and all words before it on that line when they are known to mean something else.
 */
function find(place: Place | null | undefined, tokens: readonly Token[], not: readonly Kind[]): Token | undefined {
  if (!place) return undefined;
  const least = /\p{L}+[^\p{L}]*$/u.exec(place.before)?.[0].length ?? place.before.length;
  const line = /[^\n#]*$/.exec(place.before)![0].length;
  let best: Token[] = [];
  let most = 0;
  for (const t of tokens) {
    const [before, after] = [shared(place.before, t.place.before, true), shared(place.after, t.place.after, false)];
    const against = t.kind !== null && not.includes(t.kind);
    const ahead = least ? before >= (against ? Math.max(least, line) : least) : !t.place.before;
    const behind = !against && after === place.after.length && after >= ENOUGH && LETTER.test(place.after);
    if (!(ahead || behind) || before + after < most) continue;
    if (before + after > most) [best, most] = [[], before + after];
    best.push(t);
  }
  return best[Math.min(place.nth ?? 0, best.length - 1)];
}

/** Such words before a number say that it is something beside the amount. */
const ASIDE = new RegExp(`${OTHER}|${alone('تعداد|سقف|تخفیف|مالیات')}|کارمزد`, 'u');
const isAside = ({ before }: Place): boolean => ASIDE.test(/[^\n#]*$/.exec(before)![0]);

/** The word that tells the direction. Those next to the amount count more than those further away. */
function tellingWord({ flat }: Parsed, t: Token | undefined): { word: string; way: Way } | null {
  for (const re of [STRONG, PLAIN]) {
    for (const part of [t?.label ?? '', t?.tail ?? '', flat]) {
      const word = re.exec(part)?.[0];
      if (word) return { word, way: wayIn(re, part)! };
    }
  }
  return null;
}

/** What was learned about the direction. "Somebody sent" says something else than "you sent" and "was sent": the same word with another ending. */
const learnedWay = (p: Parsed, shape: Shape | undefined): Shape['ways'][number] | undefined => shape?.ways
  .filter((w) => w.words && new RegExp(`(?<!\\p{L})${w.words.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!(?:م|ی|یم|ید|ند|ه)(?!\\p{L}))`, 'u').test(p.flat))
  .sort((a, b) => b.words.length - a.words.length)[0];

function wayOf(p: Parsed, t: Token | undefined, left: boolean, shape?: Shape): Way | null {
  if (FAILED.test(p.flat)) return null;
  if (t?.sign) return t.sign === '+' ? 'in' : 'out';
  const told = learnedWay(p, shape);
  // "To your account" beside the amount says more than a learned "transfer to".
  const strong = STRONG.exec(t?.label ?? '') ?? STRONG.exec(t?.tail ?? '');
  if (told && told.words.length >= (strong?.[0].length ?? 0)) return told.way;
  return left || !LATER.test(p.flat) ? tellingWord(p, t)?.way ?? null : null;
}

/** Whether the direction is only guessed: from a word like "purchase", which also stands in a message about one that was taken back. */
function isGuessed(p: Parsed, t: Token | undefined, shape: Shape | undefined): boolean {
  const word = tellingWord(p, t)?.word;
  return !t?.sign && !learnedWay(p, shape) && word !== undefined && !STRONG.test(word);
}

/** Reads one message. With a shape, what the user has shown goes before every guess. */
export const read = (text: string, today: Day, shape?: Shape): Reading => (isSecret(text) ? NOTHING : judge(parse(text), today, shape));

function judge(p: Parsed, today: Day, shape: Shape | undefined): Reading {
  const but = (...taken: (Token | undefined)[]): Token[] => p.tokens.filter((t) => !taken.includes(t));

  const shownAmount = find(shape?.amount, p.tokens.filter((t) => t.could && (!shape || isAside(shape.amount) || !isAside(t.place))), ['balance']);
  const shownBalance = find(shape?.balance, but(shownAmount).filter((t) => t.could !== null), ['amount', 'mark']);
  const shownMark = find(shape?.mark, but(shownAmount, shownBalance), ['amount', 'balance']);

  const amount = shownAmount ?? guessAmount(but(shownBalance, shownMark));
  const balance = shownBalance ?? (shape?.balance === null ? undefined : but(amount, shownMark).find((t) => t.kind === 'balance' && t.worth !== null));
  const way = wayOf(p, amount, balance !== undefined, shape);
  const mark = shownMark ?? (shape?.mark === null ? undefined : guessMark(but(amount, balance), way));

  const only = but(balance, mark).filter(isMoney).length === 1;
  const fee = way === 'out' && only && (OF_FEE.test(amount?.lead.split(/[.؛!؟]/).at(-1) ?? '') || FOR_FEE.test(p.flat));

  const rial = (t: Token): Rial => t.could! * ((t.unit ?? (shape?.toman ? 'toman' : 'rial')) === 'toman' ? 10 : 1);
  const at = (t: Token | undefined): number | null => (t ? p.tokens.indexOf(t) : null);
  return {
    way,
    amount: amount ? rial(amount) : null,
    balance: balance ? (balance.sign === '-' && balance.could ? -rial(balance) : rial(balance)) : null,
    mark: mark?.raw ?? null,
    fee,
    day: p.dates.map((d) => dayOf(d, today)).find((d) => d !== null) ?? null,
    time: p.time,
    spots: p.tokens.map((t) => ({ from: t.from, to: t.to, text: t.text, rial: t.could === null ? null : rial(t) })),
    at: { amount: at(amount), balance: at(balance), mark: at(mark) },
    brand: p.brand,
    frame: p.frame,
  };
}

/* ---- Learning ---- */

/** Words that stand in every message and say nothing about its direction. */
const COMMON = /^(?:مبلغ|ریال|تومان|حساب|کارت|سپرده|شما|از|به|در|با|و|است|وجه|تاریخ|ساعت|شماره|مشتری|پول|بانک|بابت|جهت|جدید|تراکنش|عملیات|گردش|پیام|پیامک|اطلاع|اطلاعیه|اینترنت|اینترنتی|انجام|ثبت|ارسال|اعلام|موفق|موفقیت)$/;
/** Verbs that need the word before them. */
const LIGHT = /^(?:می|شد|شده|شدی|شود|کرد|کردی|کردید|کرده|داد|دادی|دادید|داده|گردید|گردیده|گردد|نمود|نمودید|نموده|یافت|گرفت|گرفتی|خورد|رسید|رسیده|بود|است)$/;
/** Verbs that tell by themselves that money moved. */
const MOVED = /^(?:نشست|ریخت|رفت|پرید|افتاد|کشید|فرستاد|پرداخت|برداشت|گذاشت|انداخت|خرید|فروخت|برد|سپرد|[اآ]مد|[اآ]ورد)(?:ه|ی|ید|ند)?$/;
/** These only name a number. */
const NAMES = new RegExp(`${BALANCE}|${OTHER}`, 'gu');
const says = (part: string | null): part is string =>
  part !== null && !GREETING.test(part) && part.replace(NAMES, ' ').split(' ').some((w) => LETTER.test(w) && !COMMON.test(w) && !LIGHT.test(w));
const bare = (part: string): string => words(part).replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '').replace(/^(?:ریال|تومان)(?:\s+|$)/, '');

/** "Transfer to somebody". Who it was changes. */
const titleOf = (part: string): string => /^(.*?(?:^| )(?:از|به))(?: |$)/.exec(part)?.[1] ?? part;

/** The verb of a sentence, with the word that gives it a meaning. The names in it stand before that. */
function verbOf(sentence: string): string | null {
  const all = sentence.split(' ');
  let i = all.length - 1;
  while (i > 0 && (LIGHT.test(all[i]!) || COMMON.test(all[i]!))) i--;
  return MOVED.test(all[i]!) || all.slice(i + 1).some((w) => LIGHT.test(w)) ? all.slice(i).join(' ') : null;
}

/** The words that tell the direction of this message, for a sender whose words are not known yet. Never the name of a person. */
function phraseOf(text: string, { brand }: Parsed, t: Token): string | null {
  const s = forReading(text);
  const labelled = t.label.endsWith(':') || !LETTER.test(bare(t.tail));
  // Above a number stands a title. Behind it only a verb counts, and other numbers may come before that: "5,000 of 90,000 rial was moved".
  const [tail, ...after] = s.slice(t.to).split(/[\d\n.؛!؟]+/).map((part) => verbOf(bare(part)));
  const above = s.slice(0, s.lastIndexOf('\n', t.from) + 1).split('\n').filter((l) => !/\d/.test(l)).map(bare).filter((l) => l !== brand).reverse();
  return [labelled ? titleOf(bare(t.label)) : null, tail ?? null, ...above.map(titleOf), ...after].find((part) => says(part) && !brand?.includes(part)) ?? null;
}

/**
 * What the user has shown in one message: which number is what, and whether money came or went. The numbers are places in `spots`;
 * null says that there is none, also when something looks like it.
 */
export function learn(text: string, what: { amount: number; balance: number | null; mark: number | null; way: Way; toman?: boolean }): Shape {
  const p = parse(text);
  const at = (i: number | null): Token | undefined => (i === null ? undefined : p.tokens[i]);
  const [amount, balance, mark] = [at(what.amount)!, at(what.balance), at(what.mark)];
  const but = (...taken: (Token | undefined)[]): Token[] => p.tokens.filter((t) => !taken.includes(t));
  /** Numbers that look the same on all sides are told apart by their turn. */
  const placeOf = (t: Token, among: readonly Token[]): Place => {
    const nth = among.filter((o) => o.place.before.endsWith(t.place.before) && o.place.after.startsWith(t.place.after)).indexOf(t);
    return nth > 0 ? { ...t.place, nth } : t.place;
  };

  // The words alone have to tell the direction, because a sign may be missing next time.
  const known = wayOf(p, { ...amount, sign: '' }, balance !== undefined) === what.way;
  const phrase = known ? null : phraseOf(text, p, amount) ?? tellingWord(p, amount)?.word;
  const strong = (STRONG.exec(amount.label) ?? STRONG.exec(amount.tail))?.[0] ?? '';
  const looksLeft = but(amount, mark).some((t) => t.kind === 'balance' && t.worth !== null);
  const looksMarked = [what.way, null].some((way) => guessMark(but(amount, balance), way));
  return {
    amount: placeOf(amount, p.tokens.filter((t) => t.could)),
    ...(balance ? { balance: placeOf(balance, but(amount).filter((t) => t.could !== null)) } : looksLeft ? { balance: null } : {}),
    ...(mark ? { mark: placeOf(mark, but(amount, balance)) } : looksMarked ? { mark: null } : {}),
    ...(what.toman && (!amount.unit || (balance && !balance.unit)) ? { toman: true as const } : {}),
    ways: phrase ? [{ words: strong.length > phrase.length ? strong : phrase, way: what.way }] : [],
  };
}

/**
 * The word right before a number, with its colon, letter for letter as in the text. It is meant for the filter of the phone, so it
 * stops where the text has a mark that nobody sees.
 */
export function wordBefore(text: string, spot: Spot): string | null {
  const found = /([\p{L}\p{M}]+)([ \u00a0]*:)?[^\p{L}\p{N}]*$/u.exec(text.slice(0, spot.from));
  return found && found[1]! + (found[2] ?? '');
}

/* ---- What a purchase was for ---- */

/** What a message with a password says about the purchase it is meant for. The password itself is never part of it. */
export interface Hint { shop: string; amount: Rial }

/** Words that only say what kind of payment it is. */
const KIND = /خرید|پرداخت|انتقال|حواله|پایا|ساتنا|تراکنش|عملیات|کارت به کارت|اینترنتی?|[آا]نلاین|وجه|کالا|خدمات|قبض|شارژ/gu;
const LABELLED = /(?:^|\n)[^\p{L}\d\n]*(?:نام )?(?:فروشگاه|پذیرنده|فروشنده|گیرنده|مقصد|بابت) ?: ?(?<shop>[^\n]+)/u;
const SPOKEN = /(?:خرید|پرداخت|انتقال)(?: [^\s\d:]+)? (?:از|به) (?!مبلغ|حساب|کارت|شماره)(?<shop>[^\n]+?)(?= ?(?:(?:به |با )?مبلغ|[،؛,:]|\d{1,3}[,٬،]\d|\n|$))/u;
/**
 * Where a name ends, because the password may begin, or because the sentence ends. A shop can be called "24", but four digits in a row
 * are rather the password than a name.
 */
const NAME_ENDS = new RegExp(`(?: (?:با|و))?[^\\p{L}\\d]*(?:${CODE}|${alone('کد|است|می ?باشد')}|\\d{4})`, 'iu');
/** The name as it should be seen: Persian letters, and without the one letter that is left of a word that was cut off. */
const nameOf = (part: string): string => words(part.replace(/[يى]/g, 'ی').replace(/ك/g, 'ک')).replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N})]+$/gu, '').replace(/ \p{L}$/u, '');

export function hintOf(text: string): Hint | null {
  if (!isSecret(text)) return null;
  const p = parse(text);
  const amount = guessAmount(p.tokens.filter((t) => !isCode(t, true)));
  if (!amount) return null;
  const s = forReading(text);
  /** A place in the one spelling is the same place in the text as it was written. Nothing of the password is ever part of a name. */
  const nameAt = ([from, to]: readonly [number, number]): string => nameOf(text.slice(from, from + (NAME_ENDS.exec(s.slice(from, to))?.index ?? to - from)));
  const inWords = (re: RegExp): readonly [number, number] | undefined => new RegExp(re.source, 'du').exec(s)?.indices!.groups!.shop;
  let end = -1;
  const ownLine = (): readonly [number, number] | undefined => s.split('\n').map((line) => {
    const from = end + 1;
    end = from + line.length;
    return { line, from, to: end };
  }).filter(({ line, from, to }) => {
    const plain = words(line);
    const isKnown = p.tokens.some((t) => t.from >= from && t.to <= to && (t === amount || t.kind));
    return !isKnown && plain !== p.brand && !/:/.test(plain) && LETTER.test(plain.replace(KIND, '')) && ![GREETING, SECRET, LATER, IS_BALANCE].some((re) => re.test(plain));
  }).map(({ from, to }) => [from, to] as const)[0];
  const shop = nameAt(inWords(LABELLED) ?? inWords(SPOKEN) ?? ownLine() ?? [0, 0]);
  return /\p{L}{2}/u.test(shop) && shop.length <= 40 ? { shop, amount: amount.worth! * (amount.unit === 'toman' ? 10 : 1) } : null;
}

/** So many of the last things from one shop have to agree on where they went. */
const HABIT = 3;

/** Where things from this shop go, as long as the last ones all went to the same place. */
export function usualOf(shop: string, txns: readonly Txn[], categories: readonly Category[]): string | undefined {
  const plain = (name: string): string => even(name).replace(/[^\p{L}\d]/gu, '');
  const own = plain(shop);
  const last = sortNewest(txns.filter((t) => t.kind === 'out' && !t.shared && t.categoryId && t.note && plain(t.note) === own)).slice(0, HABIT);
  const id = last[0]?.categoryId;
  return last.every((t) => t.categoryId === id) && categories.some((c) => c.id === id && !c.hidden) ? id : undefined;
}

/* ---- Many messages ---- */

/** Two messages that were copied one after the other. Each begins with the same name and tells what is left; else it is only one. */
function apartIn(message: string): string[] {
  const lines = message.split('\n');
  const nameIn = (line: string): string => words(forReading(line));
  const name = nameIn(lines[0]!);
  if (!LETTER.test(name) || /\d/.test(name)) return [message];
  const parts: string[][] = [];
  for (const line of lines) {
    if (nameIn(line) === name) parts.push([]);
    parts.at(-1)!.push(line);
  }
  const all = parts.map((p) => p.join('\n').trim());
  return all.every((m) => HAS_BALANCE.test(forReading(m).replaceAll(UNSEEN, ''))) ? all : [message];
}

const piecesOf = (text: string): string[] => text.split(/#{3,}/).map((m) => m.trim()).filter(Boolean).flatMap(apartIn);

/** Cuts a text into its messages. One-time passwords are left out here, and only counted. */
export function split(text: string): { messages: string[]; secrets: number } {
  const all = piecesOf(text);
  const messages = all.filter((m) => !isSecret(m));
  return { messages, secrets: all.length - messages.length };
}

/** Whether the phone took the last password out before it wrote that message down. Null when no such message is there. */
export function hidesCodes(text: string): boolean | null {
  const last = piecesOf(text).findLast(isSecret);
  return last === undefined ? null : !/\d{5}/.test(even(last));
}

/** A short name for a message, made from its text. It is stored, so it may never be made in another way. */
export function keyOf(text: string): string {
  let [a, b] = [0xdeadbeef, 0x41c6ce57];
  for (const c of even(text).replace(/[\s\u200b]/g, '')) {
    const code = c.codePointAt(0)!;
    a = Math.imul(a ^ code, 2_654_435_761);
    b = Math.imul(b ^ code, 1_597_334_677);
  }
  a = Math.imul(a ^ (a >>> 16), 2_246_822_507) ^ Math.imul(b ^ (b >>> 13), 3_266_489_909);
  b = Math.imul(b ^ (b >>> 16), 2_246_822_507) ^ Math.imul(a ^ (a >>> 13), 3_266_489_909);
  return [a, b].map((n) => (n >>> 0).toString(36).padStart(7, '0')).join('');
}

/** The key of what is left of a message after the phone has taken its long numbers out. */
const cutKeyOf = (text: string): string => keyOf(even(text).replace(/\d{5,}/g, ''));

/** A message about money that has to be asked about. */
export interface Asked {
  key: string;
  text: string;
  reading: Reading;
  /** Where the money went, when a password for the same amount was asked for just before. */
  shop?: string;
}
/** A message of a known sender that could be read. */
export interface Found extends Asked { feed: Feed }
export interface Sorted {
  fresh: Found[];
  unknown: Asked[];
  /** Those the user does not want to be asked about. */
  skipped: string[];
  /** How many came before, are passwords, or have nothing to do with money. */
  old: number;
  secrets: number;
  other: number;
}

/** Only the digits, with one star for all that is covered. */
const digitsOf = (mark: string): string => mark.replace(/[^\d*]/g, '').replace(/\*+/g, '*');
/** The last digits of a number stand for all of it. Fewer than four would fit too many. */
const isEndOf = (end: string, all: string): boolean => /\d{4}$/.test(end) && new RegExp(`${end.replaceAll('*', '[\\d*]*')}$`).test(all);

/** The sender of a message: by the number of the account, else by the name at the top, else by the way it is written. */
function senderOf(feeds: readonly Feed[], as: (shape: Shape | undefined) => Reading): { feed: Feed; reading: Reading } | null {
  const all = feeds.filter((f) => !f.deleted).map((feed) => {
    const reading = as(feed.shape);
    const [a, b] = [digitsOf(feed.mark ?? ''), digitsOf(reading.mark ?? '')];
    return {
      feed,
      reading,
      number: !a || !b ? null : a === b ? 'same' : isEndOf(a, b) || isEndOf(b, a) ? 'end' : 'other',
      name: !feed.brand || !reading.brand ? null : feed.brand === reading.brand ? 'same' : 'other',
      alike: Boolean(reading.frame) && feed.frame === reading.frame,
    };
  });
  type One = (typeof all)[number];
  // Two feeds of one account are two ways of writing.
  const only = (list: One[]): One | null =>
    new Set(list.map((x) => x.feed.accountId)).size === 1 ? list.find((x) => x.alike) ?? list[0]! : null;
  const ways: ((x: One) => boolean)[] = [
    (x) => x.number === 'same',
    (x) => x.number === 'end' && x.name !== 'other',
    (x) => x.number === null && x.name === 'same',
    (x) => x.number === null && x.name === null && x.alike,
  ];
  for (const fits of ways) {
    const list = all.filter(fits);
    // When two accounts fit, only the name at the top can tell them apart. Else the user is asked.
    if (list.length) return only(list) ?? only(list.filter((x) => x.name === 'same'));
  }
  return null;
}

/** A purchase is made within minutes after its password. Hardly ever do so many other messages come in between. */
const SOON = 3;

/** Whether a number stands in a text, with or without its groups. */
const mentions = (text: string, n: number): boolean => new RegExp(`(?<!\\d)${n}(?!\\d)`).test(even(text).replace(/(?<=\d)[,٬،](?=\d{3})/g, ''));

/**
 * Turns those round whose words are only a guess, when what is left is right to the last rial if the money went the other way: a purchase
 * that was taken back, or interest that was paid to the user. It takes a balance before it, and nothing else in the same minute.
 */
function turned(fresh: readonly Found[], guessed: ReadonlySet<Found>, txns: Iterable<Txn>): Found[] {
  interface Told { at: string; left: Rial; of: Found | null }
  const told = new Map<string, Told[]>();
  const put = (id: string, one: Told): void => void (told.get(id)?.push(one) ?? told.set(id, [one]));
  for (const t of txns) {
    if (!t.sms?.length) continue;
    if (t.left !== undefined) put(t.accountId, { at: momentIn(t, t.accountId), left: t.left, of: null });
    if (t.toId && t.toLeft !== undefined) put(t.toId, { at: momentIn(t, t.toId), left: t.toLeft, of: null });
  }
  for (const f of fresh) {
    const { balance, day, time } = f.reading;
    if (balance !== null && day && time) put(f.feed.accountId, { at: `${day} ${time}`, left: balance, of: f });
  }
  const other = new Set<Found>();
  for (const list of told.values()) {
    list.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0)).forEach(({ at, left, of }, i) => {
      const last = list[i - 1];
      if (!of || !last || last.at === at || list[i + 1]?.at === at) return;
      const { way, amount } = of.reading;
      if (last.left + (way === 'in' ? -amount! : amount!) === left) other.add(of);
    });
  }
  return fresh.map((f) => (guessed.has(f) && other.has(f) ? { ...f, reading: { ...f.reading, way: f.reading.way === 'in' ? 'out' : 'in', fee: false } } : f));
}

/**
 * A bank also writes about offers, and about what will be. Without an hour, a balance, a sign or the number of the account, only a message
 * like the one that the user has shown is believed.
 */
const hasHappened = (r: Reading, p: Parsed, feed: Feed): boolean =>
  r.time !== null || r.balance !== null || Boolean(p.tokens[r.at.amount!]?.sign) || r.frame === feed.frame || Boolean(feed.mark && r.mark);

/** Sorts what was pasted or read from a file. `txns` holds deleted items too: what the user threw away does not come back. */
export function sortOut(text: string, { feeds, txns, skipped, today }: {
  feeds: readonly Feed[]; txns: Iterable<Txn>; skipped: ReadonlySet<string>; today: Day;
}): Sorted {
  const known = new Set<string>();
  const items = [...txns];
  for (const t of items) {
    for (const key of t.sms ?? []) known.add(key);
    // One that was put away because another item took its message has none. It is known there.
    if (t.id.startsWith('sms-') && !(t.deleted && !t.sms)) known.add(t.id.slice(4));
  }
  const result: Sorted = { fresh: [], unknown: [], skipped: [], old: 0, secrets: 0, other: 0 };
  const guessed = new Set<Found>();
  /** What the last passwords were for, and how many messages have come since. */
  let hints: (Hint & { since: number })[] = [];
  const shopOf = (message: string, reading?: Reading): string | undefined => {
    const own = reading?.way === 'in' ? undefined : hints.findLast((h) => reading?.amount === h.amount || mentions(message, h.amount));
    hints = hints.map((h) => ({ ...h, since: h.since + 1 })).filter((h) => h.amount !== own?.amount && h.since < SOON);
    return own?.shop;
  };
  const all = piecesOf(text).map((message) => ({ message, secret: isSecret(message), own: keyOf(message), cut: cutKeyOf(message) }));
  // A message about money that also speaks of a password is written by both parts of the phone: as it is, and without its long numbers.
  const whole = new Map<string, number>();
  for (const { secret, own, cut } of all) if (!secret && own !== cut) whole.set(cut, (whole.get(cut) ?? 0) + 1);
  const times = new Map<string, number>();
  for (const { message, secret, own, cut } of all) {
    if (secret) {
      result.secrets++;
      const hint = hintOf(message);
      if (hint) hints.push({ ...hint, since: 0 });
      continue;
    }
    const twins = own === cut ? whole.get(own) ?? 0 : 0;
    if (twins) {
      whole.set(own, twins - 1);
      result.old++;
      continue;
    }
    const time = (times.get(own) ?? 0) + 1;
    times.set(own, time);
    const key = time > 1 ? `${own}-${time}` : own;
    const keyIn = (list: ReadonlySet<string>): string | undefined => (list.has(key) ? key : own !== cut && list.has(cut) ? cut : undefined);
    const aside = keyIn(skipped);
    if (aside || keyIn(known)) {
      if (keyIn(known)) result.old++;
      else result.skipped.push(aside!);
      shopOf(message);
      continue;
    }
    const parsed = parse(message);
    const as = (shape?: Shape): Reading => judge(parsed, today, shape);
    const sender = senderOf(feeds, as);
    const reading = sender?.reading ?? as();
    const shop = shopOf(message, reading);
    const one: Asked = { key, text: message, reading, ...(shop ? { shop } : {}) };
    // Money that moved twice leaves two balances. The same one again is the same message, delivered twice.
    if (time > 1 && reading.balance !== null) result.old++;
    else if (reading.amount === null && reading.balance === null) result.other++;
    else if (sender && reading.amount !== null && reading.way && hasHappened(reading, parsed, sender.feed)) {
      const found: Found = { ...one, feed: sender.feed };
      result.fresh.push(found);
      if (isGuessed(parsed, parsed.tokens[reading.at.amount!], sender.feed.shape)) guessed.add(found);
    } else result.unknown.push(one);
  }
  return guessed.size ? { ...result, fresh: turned(result.fresh, guessed, items) } : result;
}

/* ---- What the bank says is left ---- */

export type NewTxn = Omit<Txn, 'type' | 'updatedAt' | 'by' | 'createdAt'>;

const apart = (a: Moment, b: Moment): number => Math.abs(minuteOf(a) - minuteOf(b));

/** Those from place `i` on that are no later than this minute, in a list that is in the order of time. */
function until<T extends { minute: number }>(list: readonly T[], i: number, minute: number): T[] {
  let end = i;
  while (end < list.length && list[end]!.minute <= minute) end++;
  return list.slice(i, end);
}

/** Written by hand up to this many minutes before or after the message, it is still the same thing. */
const BY_HAND = 360;
const near = (a: Moment, b: Moment): boolean => a.day === b.day || apart(a, b) <= BY_HAND;
/** The two messages of one transfer, in minutes. */
const TOGETHER = 30;

/** The id of a fee that no message told, with the key of the message it belongs to. */
export const HIDDEN = /^sms-(.+)-fee$/;

/** What the messages of an account have written down: their items, and the fees that were found for these. */
export function cameFrom(accountId: string, txns: readonly Txn[]): Txn[] {
  const own = new Set(txns.filter((t) => t.sms?.length && (t.accountId === accountId || t.toId === accountId)));
  const keys = new Set([...own].flatMap((t) => (t.accountId === accountId ? t.sms! : [])));
  return txns.filter((t) => own.has(t) || (t.accountId === accountId && keys.has(HIDDEN.exec(t.id)?.[1] ?? '')));
}

/** What one item did to an account, and when it did. */
interface Step<T> {
  item: T;
  at: Moment;
  /** The hidden fee that was found for it. */
  fee: T | undefined;
  minute: number;
  by: Rial;
  /** What the bank said was left after it. */
  told: Rial | undefined;
  /** How much more that is than expected. Null when there was nothing to expect. */
  gap: Rial | null;
}

/** How much more the bank has than expected after a step. */
const gapOf = (s: Step<unknown>, left: Rial | null): Rial | null => (s.told === undefined || left === null ? null : s.told - left - s.by);

/** A fee that nobody told has to be small, because it could also be something else. */
const HIGHEST_HIDDEN = 100_000;
const HIDDEN_SHARE = 0.002;
/** Whether the bank has less by no more than a fee, after money went out. */
const isKept = (s: Step<NewTxn>, gap: Rial | null): boolean =>
  s.by < 0 && gap !== null && gap < 0 && -gap < s.item.amount && (-gap <= HIGHEST_HIDDEN || -gap <= s.item.amount * HIDDEN_SHARE);

/** Something without a balance of its own may be written down, or told, up to so many minutes too late. */
const LATE = 3 * 1_440;

/** Whether the next balance is right, or at most a fee away, with step `j` standing where it stands. `i` is a step before it that tells a balance. */
function belongsThere(steps: readonly Step<NewTxn>[], i: number, j: number): boolean {
  let from = j;
  while (from > i + 1 && steps[from - 1]!.told === undefined) from--;
  let left = steps[from - 1]!.told!;
  for (const s of steps.slice(from)) {
    const gap = gapOf(s, left);
    if (gap !== null) return gap === 0 || isKept(s, gap);
    left += s.by;
  }
  return false;
}

/** Which step came next, from `i` on. Most often the first; but messages do not always arrive in order, and what is written by hand is written later. */
function nextOf<T extends NewTxn>(steps: readonly Step<T>[], i: number, left: Rial | null): Step<T> {
  const first = steps[i]!;
  if (gapOf(first, left) === 0) return first;
  const within = (minutes: number): Step<T>[] => until(steps, i, first.minute + minutes);
  // A balance that is right to the last rial tells that nothing else happened before it.
  const exact = within(TOGETHER).find((s) => gapOf(s, left) === 0);
  if (exact || first.told === undefined) return exact ?? first;

  const kept = (s: Step<T>, before: Rial | null): boolean => isKept(s, gapOf(s, before));
  const now = kept(first, left) ? [first] : within(0);
  // Something that comes later, but makes a balance of this minute right and none after it. Two messages may also tell the same balance.
  const gaps = new Map([...now].reverse().map((s) => [gapOf(s, left), s]));
  const missing = within(LATE).find((u, n) => {
    const s = gaps.get(u.by);
    return n > 0 && s !== undefined && u !== s && (u.told === undefined || u.told === s.told) && !belongsThere(steps, i, i + n);
  });
  if (missing) {
    missing.told = undefined;
    return missing;
  }
  // In one minute the balances tell the order.
  const follows = (s: Step<T>, before: Rial | null): boolean => gapOf(s, before) === 0 || kept(s, before);
  return now.find((s) => follows(s, left)) ?? now.find((s) => !now.some((o) => o !== s && follows(s, o.told ?? null))) ?? first;
}

/** Everything that happened to one account, in the order in which the bank saw it. */
function walk<T extends NewTxn & { createdAt?: number }>(id: string, items: readonly T[]): Step<T>[] {
  const hiddenIn = (t: T): string => HIDDEN.exec(t.id)?.[1] ?? '';
  // Something that was already in the first balance happened before the hour it was written, unless a message told the hour.
  const own = items.filter((t) => (t.accountId === id || (t.kind === 'move' && t.toId === id)) && (!t.early || t.sms?.length || hiddenIn(t)));
  const parents = new Set(own.flatMap((t) => (t.accountId === id ? t.sms?.slice(0, 1) ?? [] : [])));
  const fees = new Map(own.filter((t) => parents.has(hiddenIn(t))).map((t) => [hiddenIn(t), t]));
  // In one minute: first the messages that tell no balance, because one without a time is put right before the next one.
  const quiet = (s: Step<T>): number => (s.told === undefined && s.item.sms?.length ? 0 : 1);
  const made = (s: Step<T>): number => s.item.createdAt ?? Number.MAX_SAFE_INTEGER;
  const stepOf = (item: T): Step<T> => {
    const from = item.accountId === id;
    const [day, time] = momentIn(item, id).split(' ') as [Day, string];
    const fee = from ? fees.get(item.sms?.[0] ?? '') : undefined;
    const told = item.sms?.length || isTyped(item) ? (from ? item.left : item.toLeft) : undefined;
    return { item, at: { day, time }, fee, minute: minuteOf({ day, time }), by: changeIn(item, id) - (fee?.amount ?? 0), told, gap: null };
  };

  const all: Step<T>[] = [];
  let left: Rial | null = null;
  // Nothing goes past a number that somebody typed in. What was missing until then is in that item, whatever it was.
  for (const { items: between, typed } of partsOf(id, own.filter((t) => fees.get(hiddenIn(t)) !== t))) {
    const steps = between.map(stepOf).sort((a, b) => a.minute - b.minute || quiet(a) - quiet(b) || made(a) - made(b));
    for (let i = 0; i < steps.length; i++) {
      const step: Step<T> = nextOf(steps, i, left);
      if (step !== steps[i]) {
        steps.splice(steps.indexOf(step, i), 1);
        steps.splice(i, 0, step);
      }
      step.gap = gapOf(step, left);
      left = step.told ?? (left === null ? null : left + step.by);
    }
    for (const step of steps) all.push(step);
    if (!typed) continue;
    all.push(stepOf(typed));
    left = typed.left!;
  }
  return all;
}

export interface Told extends Moment {
  bank: Rial;
  book: Rial;
  /** The first message that shows this difference: what is missing happened before it. */
  since: Moment;
}

/** So many of the latest are tried. Among more of them some would fit by chance. */
const TRIED = 12;
/** Whether some of these make up the whole difference. */
const makeUp = (gap: Rial, of: readonly Rial[]): boolean => of.some((x, i) => x === gap || makeUp(gap - x, of.slice(i + 1)));

/** What the bank said last about an account, and what the app had right after the same item. */
export function toldOf(account: Account, txns: Iterable<Txn>): Told | null {
  let book = account.opening;
  let told: Told | null = null;
  let after: Rial[] = [];
  for (const { item: { early, sms }, at: { day, time }, by, told: bank } of walk(account.id, [...txns].filter((t) => !t.deleted || isTyped(t)))) {
    // Counted the same way as the balance that the app shows.
    if (`${day} ${time}` < account.openedAt) continue;
    if (!early) book += by;
    if (bank === undefined) {
      if (!early && !sms?.length) after.push(by);
      continue;
    }
    const since: Moment = told && told.bank - told.book === bank - book ? told.since : { day, time };
    told = { bank, book, day, time, since };
    after = [];
  }
  // What was missing stands behind the last message when it was written down later: in one piece or in several, and the same when
  // one item of the bank was divided. A difference that is not told is told by the next message; a false one would lead to a mistake.
  return told && makeUp(told.bank - told.book, after.slice(-TRIED)) ? { ...told, book: told.bank } : told;
}

/* ---- From messages to items ---- */

/** What one message did to one account. */
interface Half extends Moment {
  key: string;
  kind: Way;
  accountId: string;
  amount: Rial;
  left: Rial | undefined;
  shop: string | undefined;
  /** It is about a fee of the bank. */
  fee: boolean;
  /** It says itself when it happened. */
  timed: boolean;
}

const HIGHEST_FEE = 350_000;
const FEE_SHARE = 0.02;
/** Money does not arrive before it has left, but the clocks of two banks may differ by some minutes. */
const CLOCKS = 5;
const FEE_NOTE = 'کارمزدِ بانک';

/** When a message happened. One that does not say so came before the next one that does, or just now. */
const momentOf = ({ day, time }: Reading, next: Moment): Moment =>
  day ? { day, time: time ?? (day === next.day ? next.time : NO_HOUR) }
    : { day: time && time > next.time ? addDays(next.day, -1) : next.day, time: time ?? next.time };

/** One minute later on the same day. */
function later({ day, time }: Moment): Moment {
  const minute = Math.min(minuteOf({ day, time }) - minuteOf({ day, time: '00:00' }) + 1, 1_439);
  return { day, time: `${pad(Math.floor(minute / 60))}:${pad(minute % 60)}` };
}

/**
 * When a message without an hour happened: when it was written down by hand, or, if it says what was left, on that side of a balance that is
 * known.
 */
function besideKnown({ way, amount, balance, day, time }: Reading, id: string, txns: readonly Txn[], accounts: readonly Account[]): Moment | null {
  if (time || !day || !way || !amount || balance === null) return null;
  const by = way === 'in' ? amount : -amount;
  const own = txns.find((t) => t.day === day && hasHour(t) && t.amount === amount && !t.deleted && !t.sms?.length && !isTyped(t)
    && (t.kind === 'move' ? (way === 'in' ? t.toId : t.accountId) === id : t.kind === way && t.accountId === id));
  if (own) return { day, time: own.time };
  const account = accounts.find((a) => a.id === id && a.openedAt.startsWith(day));
  const opened = account && { day, time: account.openedAt.slice(11) };
  if (opened && account.opening + by === balance) return opened;
  if (opened && account.opening === balance) return sooner(opened, '');
  const typed = txns.find((t) => t.accountId === id && t.day === day && isTyped(t) && (t.left === balance || t.left! + by === balance));
  return !typed ? null : typed.left === balance || !hasHour(typed) ? { day, time: typed.time } : later(typed);
}

/** What a new account begins with: what was in it right before its first message. Null when that does not tell what is left. */
export function startOf(reading: Reading, at: Moment): Pick<Account, 'opening' | 'openedAt'> | null {
  const { way, amount, balance } = reading;
  if (!way || !amount || balance === null) return null;
  const { day, time } = momentOf(reading, at);
  return { opening: way === 'out' ? balance + amount : balance - amount, openedAt: `${day} ${time}` };
}

/** What the messages did, in the order of time. */
function halvesOf(fresh: readonly Found[], at: Moment, txns: readonly Txn[], accounts: readonly Account[]): Half[] {
  const halves: Half[] = [];
  let next = at;
  for (const { key, reading, feed, shop } of [...fresh].reverse()) {
    next = besideKnown(reading, feed.accountId, txns, accounts) ?? momentOf(reading, next);
    const { way, amount, balance, fee, day, time } = reading;
    if (way && amount) halves.push({ key, kind: way, accountId: feed.accountId, amount, left: balance ?? undefined, shop, fee, timed: Boolean(day && time), ...next });
  }
  return halves.reverse().sort((a, b) => minuteOf(a) - minuteOf(b));
}

/** When one of several messages happened, by what stands around it. */
export function whenWas(key: string, fresh: readonly Found[], at: Moment): Moment | undefined {
  const found = halvesOf(fresh, at, [], []).find((h) => h.key === key);
  return found && { day: found.day, time: found.time };
}

/** Whether a side of a move has its message. A single one is that of the side the money left, unless only the other side has told something. */
function hasSide(t: Txn, side: Way): boolean {
  const count = t.sms?.length ?? 0;
  const arrived = t.left === undefined && (t.toLeft !== undefined || t.toAt !== undefined);
  return count > 1 || (count === 1 && (side === 'in') === arrived);
}

/** When a move arrived, if that was not in the minute in which it left. */
const arrivedAt = (into: Moment, out: Moment): string | undefined => (apart(into, out) ? `${into.day} ${into.time}` : undefined);

/** Whether the bank may have kept so much of a transfer. */
const canBeFee = (fee: Rial, amount: Rial): boolean => fee >= 0 && fee <= HIGHEST_FEE && fee < amount * FEE_SHARE;

const filled = <T extends object>(item: T): T => Object.fromEntries(Object.entries(item).filter(([, value]) => value !== undefined)) as T;
const nearest = <T extends Moment>(list: readonly T[], to: Moment): T | undefined => [...list].sort((a, b) => apart(a, to) - apart(b, to))[0];

/** What was written down without its message takes that. An item takes one, and a move takes one for each side. */
function handOut(live: readonly Txn[], nameFor: (h: Half) => Partial<Txn>) {
  const changes = new Map<string, [Txn, Partial<Txn>]>();
  const change = (t: Txn, patch: Partial<Txn>): void => void changes.set(t.id, [t, { ...changes.get(t.id)?.[1], ...patch }]);
  const used = new Set<string>();

  /** Whoever writes a move down may not know that the bank keeps a fee. */
  const takes = (t: Txn, h: Half, withFee: boolean): boolean => {
    const more = h.amount - t.amount;
    const same = more === 0 || (t.kind === 'move' && h.kind === 'out' && (t.fee ? more === t.fee : withFee && canBeFee(more, h.amount)));
    if (!same || used.has(`${t.id} ${h.kind}`) || !near(t, h)) return false;
    if (t.kind !== 'move') return t.kind === h.kind && t.accountId === h.accountId && !t.sms?.length && !HIDDEN.test(t.id);
    return !h.fee && !hasSide(t, h.kind) && (h.kind === 'in' ? t.toId : t.accountId) === h.accountId;
  };
  const give = (t: Txn, h: Half): void => {
    const arrived = t.kind === 'move' && h.kind === 'in';
    const now = { ...t, ...changes.get(t.id)?.[1] };
    const keys = now.sms ?? [];
    // The bank knows better when it was. A move has the time of the side the money left, as soon as that is told, and remembers when it arrived.
    const knows = h.timed && !(arrived && (hasSide(t, 'out') || used.has(`${t.id} out`)));
    const moment = `${h.day} ${h.time}`;
    const toAt = arrived && h.timed ? (knows ? moment : arrivedAt(h, now)) : undefined;
    used.add(`${t.id} ${h.kind}`);
    change(t, {
      sms: arrived ? [...keys, h.key] : [h.key, ...keys],
      // Without a message, what was left had only been typed in, and that was at another moment.
      ...(h.left !== undefined ? (arrived ? { toLeft: h.left } : { left: h.left }) : keys.length || now.left === undefined ? {} : { left: undefined }),
      ...(knows ? { day: h.day, time: h.time } : {}),
      ...(toAt ? { toAt } : knows && now.toAt === moment ? { toAt: undefined } : {}),
      ...(t.kind === 'move' && h.kind === 'out' && !t.fee && h.amount > t.amount ? { fee: h.amount - t.amount, categoryId: MISC_ID } : {}),
      // What the user has said stays.
      ...(t.kind === 'move' || (h.fee && t.categoryId) ? {} : Object.fromEntries(Object.entries(nameFor(h)).filter(([key]) => !t[key as keyof Txn]))),
    });
  };
  // Among the items of years only a few have the right amount: just the same, or a little less in a move without a fee.
  const [byAmount, feeless]: [Map<Rial, Txn[]>, Map<number, Txn[]>] = [new Map(), new Map()];
  const put = (map: Map<number, Txn[]>, key: number, t: Txn): void => void (map.get(key)?.push(t) ?? map.set(key, [t]));
  const stepOf = (amount: Rial): number => Math.floor(amount / HIGHEST_FEE);
  for (const t of live) {
    // A difference that nobody has explained is not one thing. It gets smaller by what the message tells.
    if ((t.kind !== 'move' ? t.sms?.length : (t.sms?.length ?? 0) > 1) || (isTyped(t) && isUnnamed(t))) continue;
    for (const amount of new Set([t.amount, t.amount + (t.fee ?? 0)])) put(byAmount, amount, t);
    if (t.kind === 'move' && !t.fee) put(feeless, stepOf(t.amount), t);
  }
  const candidates = (h: Half | undefined, withFee: boolean): readonly Txn[] =>
    !h ? [] : withFee ? [0, 1].flatMap((less) => feeless.get(stepOf(h.amount) - less) ?? []) : byAmount.get(h.amount) ?? [];
  /**
   * Gives out what fits, those first that are the closest to each other, and tells what is left. An amount that is just the same
   * goes before one that has a fee in it. What came with one item (`halvesOf`) goes to one item, or stays where it is.
   */
  const giveOut = <T extends Moment>(list: readonly T[], halvesOf: (x: T) => readonly Half[], may: (t: Txn, x: T) => boolean = () => true): T[] => {
    const left = new Set(list);
    for (const withFee of [false, true]) {
      const pairs = [...left].flatMap((x) => {
        const halves = halvesOf(x);
        const fits = (t: Txn): boolean => halves.every((h) => takes(t, h, withFee));
        return candidates(halves[0], withFee).filter((t) => fits(t) && may(t, x)).map((t) => ({ x, t, halves, fits, far: apart(t, x) }));
      });
      for (const { x, t, halves, fits } of pairs.sort((a, b) => a.far - b.far)) {
        if (!left.has(x) || !fits(t)) continue;
        for (const h of halves) give(t, h);
        left.delete(x);
      }
    }
    return [...left];
  };
  return { changes, change, giveOut };
}

/**
 * Turns messages into items. What is already written down only takes the message, and the two halves of a transfer become one move.
 * `txns` holds deleted items too: a fee that the user threw away does not come back. `categories` are those a shop may go to by itself.
 */
export function entriesOf(
  fresh: readonly Found[], txns: readonly Txn[], at: Moment, categories: readonly Category[] = [], accounts: readonly Account[] = [],
): { add: NewTxn[]; change: [Txn, Partial<Txn>][] } {
  const live = txns.filter((t) => !t.deleted);
  const add: NewTxn[] = [];
  const nameFor = (h: Half): Partial<Txn> =>
    h.fee ? { categoryId: MISC_ID, note: FEE_NOTE } : h.shop && h.kind === 'out' ? filled({ note: h.shop, categoryId: usualOf(h.shop, live, categories) }) : {};
  const { changes, change, giveOut } = handOut(live, nameFor);
  const left = giveOut(halvesOf(fresh, at, txns, accounts), (h) => [h]);

  /** Earlier messages without a name may be the other half of what has come now. */
  const waiting = live.filter((t): t is Txn & { kind: Way } => Boolean(t.sms?.length) && isUnnamed(t));
  const feeOf = (a: Half | Txn, b: Half | Txn): Rial => (a.kind === 'out' ? a.amount - b.amount : b.amount - a.amount);
  const done = new Set<Half | Txn>();
  const others = [...left, ...waiting].filter((x) => x.fee !== true).map((x) => ({ x, minute: minuteOf(x) })).sort((a, b) => a.minute - b.minute);
  let start = 0;
  for (const h of left) {
    if (done.has(h)) continue;
    const minute = minuteOf(h);
    // What is too early for this one is too early for all that follow.
    while (start < others.length && others[start]!.minute < minute - TOGETHER) start++;
    const mates = h.fee ? [] : until(others, start, minute + TOGETHER).filter((o) => {
      if (o.x.kind === h.kind || o.x.accountId === h.accountId || done.has(o.x)) return false;
      const later = (o.minute - minute) * (h.kind === 'out' ? 1 : -1);
      return canBeFee(feeOf(h, o.x), Math.max(h.amount, o.x.amount)) && later >= -CLOCKS && later <= TOGETHER;
    }).map((o) => o.x);
    const fee = Math.min(...mates.map((x) => feeOf(h, x)));
    const mate = nearest(mates.filter((x) => feeOf(h, x) === fee), h);
    if (!mate) {
      add.push(filled({ id: `sms-${h.key}`, kind: h.kind, accountId: h.accountId, amount: h.amount, day: h.day, time: h.time, left: h.left, sms: [h.key], ...nameFor(h) }));
      continue;
    }
    done.add(h).add(mate);
    const [out, into] = h.kind === 'out' ? [h, mate] : [mate, h];
    const keys = (x: Half | Txn): string[] => ('key' in x ? [x.key] : x.sms!);
    const move = {
      kind: 'move' as const, accountId: out.accountId, toId: into.accountId, amount: into.amount, day: out.day, time: out.time, toAt: arrivedAt(into, out),
      fee: fee || undefined, categoryId: fee ? MISC_ID : undefined, left: out.left, toLeft: into.left, sms: [...keys(out), ...keys(into)],
    };
    if ('key' in mate) add.push(filled({ id: `sms-${keys(out)[0]}`, ...move }));
    else change(mate, { ...move, source: undefined });
  }

  // Now the balances: did the bank keep something without a word?
  const before = new Map(txns.map((t) => [t.id, t]));
  const isNew = new Set([...changes.keys(), ...add.map((t) => t.id)]);
  // The user may have deleted an item, but at the bank its message still moved the money.
  const all: NewTxn[] = [...txns.filter((t) => !t.deleted || t.sms?.length || isTyped(t)).map((t) => ({ ...t, ...changes.get(t.id)?.[1] })), ...add];
  for (const id of new Set(all.filter((t) => isNew.has(t.id)).map((t) => t.accountId))) {
    const steps = walk(id, all);
    steps.forEach((step, i) => {
      const { item, fee, gap } = step;
      // A message that came late explains the difference after all.
      if (fee && gap === fee.amount) change(before.get(fee.id)!, { deleted: true });
      const key = `sms-${item.sms?.[0]}-fee`;
      if (gap === null || !isKept(step, gap) || !isNew.has(item.id) || before.has(key)) return;
      // Money that the user only wrote down to make the numbers equal never came.
      const since = steps.findLastIndex((s, j) => j < i && s.told !== undefined);
      if (steps.slice(since + 1, i).some((s) => s.by === -gap && !s.item.sms?.length)) return;
      if (item.kind === 'move' && !item.fee) Object.assign(changes.get(item.id)?.[1] ?? item, { fee: -gap, categoryId: MISC_ID });
      else add.push(filled({ id: key, kind: 'out', accountId: id, amount: -gap, day: item.day, time: item.time, categoryId: MISC_ID, note: FEE_NOTE, early: item.early }));
    });
  }
  return { add: add.sort((a, b) => minuteOf(a) - minuteOf(b)), change: [...changes.values()] };
}

/* ---- What the user says about it ---- */

/** What the messages of an item told, once for each side that has one. */
function halvesIn(t: Txn): Half[] {
  const sides: readonly Way[] = t.kind === 'move' ? (['out', 'in'] as const).filter((side) => hasSide(t, side)) : t.sms?.length ? [t.kind] : [];
  return sides.map((kind, i): Half => {
    const into = t.kind === 'move' && kind === 'in';
    const accountId = into ? t.toId! : t.accountId;
    const [day, time] = momentIn(t, accountId).split(' ') as [Day, string];
    return {
      key: t.sms![i]!, kind, accountId, amount: t.amount + (into ? 0 : t.fee ?? 0), left: into ? t.toLeft : t.left,
      shop: undefined, fee: t.kind === 'out' && t.note === FEE_NOTE, timed: true, day, time,
    };
  });
}

type Said = Pick<Txn, 'kind' | 'accountId' | 'toId' | 'amount' | 'day' | 'time'>;

/**
 * What becomes of the messages of an item when the user says that it was something else. One message stays with its item. Of the two of a
 * move only those stay that still say the same, and what the other one told is something by itself again: at the bank it did happen. What
 * the bank said was left holds only for that account at that moment.
 */
export function retold(was: Txn, now: Said): { patch: Partial<Txn>; add: NewTxn[] } {
  const isSame = (['kind', 'accountId', 'toId', 'day', 'time'] as const).every((key) => was[key] === now[key]);
  if (isSame && (was.sms?.length || !isTyped(was) || was.amount === now.amount)) return { patch: {}, add: [] };
  const halves = halvesIn(was);
  const own = halves.filter((h) => (now.kind === 'move' ? (h.kind === 'in' ? now.toId : now.accountId) === h.accountId : h.kind === now.kind && h.accountId === now.accountId));
  const rest = halves.length > 1 ? halves.filter((h) => !own.includes(h)) : [];
  const [first] = own;
  const sameTime = was.day === now.day && was.time === now.time;
  const alone = first && own.length === 1 && sameTime ? first : undefined;
  const arrived = now.kind === 'move' && alone?.kind === 'in';
  return {
    patch: {
      left: sameTime && !arrived ? (alone ?? (own.length ? was : undefined))?.left : undefined,
      toLeft: arrived ? alone.left : own.length > 1 && sameTime ? was.toLeft : undefined,
      toAt: arrived ? `${alone.day} ${alone.time}` : own.length > 1 && sameTime ? was.toAt : undefined,
      ...(alone ? { day: alone.day, time: alone.time } : {}),
      ...(rest.length ? {
        sms: own.length ? own.map((h) => h.key) : undefined,
        // Together with its fee, which only a move has.
        ...(alone && now.kind !== 'move' && now.amount === was.amount ? { amount: alone.amount } : {}),
      } : {}),
    } as Partial<Txn>,
    add: rest.map((h) => filled({
      id: `sms-${h.key}${was.id === `sms-${h.key}` ? '-own' : ''}`, kind: h.kind, accountId: h.accountId, amount: h.amount, day: h.day, time: h.time, left: h.left, sms: [h.key],
    })),
  };
}

/**
 * What was read as a thing by itself, and is the other side of what the user calls a move. Whatever has a name stays: that is something
 * else. The move takes the messages of those that go.
 */
export function otherSide(move: Txn, txns: readonly Txn[]): { patch: Partial<Txn>; go: Txn[] } {
  const halves = txns.filter((t) => t.id !== move.id && !t.deleted && t.sms?.length === 1 && isUnnamed(t)).flatMap((from) => halvesIn(from).map((h) => ({ ...h, from })));
  const { changes, giveOut } = handOut([move], () => ({}));
  const left = new Set(giveOut(halves, (h) => [h]));
  return { patch: changes.get(move.id)?.[1] ?? {}, go: halves.filter((h) => !left.has(h)).map((h) => h.from) };
}

/* ---- Two devices ---- */

const byId = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
/** Something written by hand keeps its place before what only a message has made. */
const handFirst = (a: Txn, b: Txn): number => Number(a.id.startsWith('sms-')) - Number(b.id.startsWith('sms-')) || byId(a.id, b.id);
/** The word of the user goes before what a message alone says, and the last word before an earlier one. */
const tellsMore = (a: Txn, b: Txn): number => Number(isUnnamed(a)) - Number(isUnnamed(b)) || b.updatedAt - a.updatedAt || byId(b.by, a.by) || byId(a.id, b.id);

/** All that is known of one thing: what the first one says, and what only the others know. */
function allOf(first: Txn, others: readonly Txn[]): Partial<Txn> {
  const same = others.filter((t) => t.kind === first.kind && t.accountId === first.accountId && t.toId === first.toId && t.amount === first.amount);
  const or = <K extends keyof Txn>(key: K): Txn[K] | undefined => first[key] ?? same.find((t) => t[key] !== undefined)?.[key];
  const { kind, accountId, toId, amount, day, time, sms, source, categoryId } = first;
  return {
    kind, accountId, toId, amount, day, time, sms, source, categoryId: source ? categoryId : or('categoryId'),
    fee: or('fee'), note: or('note'), shared: or('shared'), early: or('early'), left: or('left'), toLeft: or('toLeft'), toAt: or('toAt'),
  } as Partial<Txn>;
}

/** What becomes of items that belong together: some stay, changed or not, and the others go. */
export interface Same { stay: [Txn, Partial<Txn>][]; go: Txn[] }

/** Items that have messages in common, sorted out so that each message belongs to one of them, and none to nobody. */
function sortTwins(items: readonly Txn[]): { stay: [Txn, Partial<Txn>][]; go: Txn[] } {
  const used = new Set<string>();
  const [whole, partly]: [Txn[], Txn[]] = [[], []];
  /** A move that has the messages of both sides says more than one that has the message of one, unless somebody has called that something else. */
  const isWhole = (t: Txn): boolean => t.kind === 'move' && t.sms!.length > 1
    && items.every((o) => o === t || isUnnamed(o) || (o.kind === 'move' && o.accountId === t.accountId && o.toId === t.toId && o.amount === t.amount));
  for (const t of [...items].sort((a, b) => Number(isWhole(b)) - Number(isWhole(a)) || tellsMore(a, b))) {
    const free = t.sms!.every((key) => !used.has(key));
    (free ? whole : partly).push(t);
    if (free) for (const key of t.sms!) used.add(key);
  }
  const stay: [Txn, Partial<Txn>][] = [];
  const go = new Set<Txn>();
  for (const t of partly) {
    // One device has tied it to another message than the other device did. The one that nobody else has is something by itself.
    const alone = halvesIn(t).find((h) => !used.has(h.key));
    if (!alone) {
      go.add(t);
      continue;
    }
    const { key, kind, accountId, amount, left, day, time } = alone;
    used.add(key);
    stay.push([t, { kind, accountId, amount, left, day, time, sms: [key], toId: undefined, toLeft: undefined, toAt: undefined, fee: undefined, categoryId: undefined, source: undefined }]);
  }
  for (const t of whole) {
    const others = [...go].filter((o) => o.sms!.some((key) => t.sms!.includes(key)));
    const [place] = [t, ...others].sort(handFirst) as [Txn];
    stay.push([place, allOf(t, others)]);
    go.delete(place);
    if (place !== t) go.add(t);
  }
  return { stay, go: [...go] };
}

/**
 * What two devices know of one and the same thing: one has it by hand and the other one by its message, or both have read that message.
 * `strangers` tells that something by hand and what a message told were not on one device yet. Whoever saw them side by side knows that
 * they are two.
 */
export function sameThings(txns: readonly Txn[], strangers: (byHand: Txn, told: Txn) => boolean): Same[] {
  const live = txns.filter((t) => !t.deleted).sort((a, b) => byId(a.id, b.id));
  const { changes, giveOut } = handOut(live, () => ({}));
  const rest = giveOut(live.filter((t) => t.sms?.length), halvesIn, (t, told) => t.kind === told.kind && strangers(t, told));
  // One side of a transfer, unless somebody has already called it something else.
  giveOut(rest, halvesIn, (t, told) => t.kind !== told.kind && isUnnamed(told) && strangers(t, told));

  const now = new Map(live.map((t) => [t.id, { ...t, ...changes.get(t.id)?.[1] } as Txn]));
  const holders = new Map<string, string[]>();
  for (const { id, sms } of now.values()) for (const key of sms ?? []) holders.set(key, [...(holders.get(key) ?? []), id]);
  const groups = new Map<string, Set<string>>();
  for (const ids of holders.values()) {
    if (ids.length < 2) continue;
    const group = new Set(ids.flatMap((id) => [...(groups.get(id) ?? [id])]));
    for (const id of group) groups.set(id, group);
  }
  const before = new Map(live.map((t) => [t.id, t]));
  return [...new Set(groups.values())].map((group) => {
    const { stay, go } = sortTwins([...group].map((id) => now.get(id)!));
    return { stay: stay.map(([t, patch]) => [before.get(t.id)!, patch]), go: go.map((t) => before.get(t.id)!) };
  });
}

/**
 * What changes when the messages of one account turn out to be those of another one. What somebody has written there by hand takes the
 * message that tells the same: these two were never side by side.
 */
export function movedTo(from: string, to: string, txns: readonly Txn[]): [Txn, Partial<Txn>][] {
  // Also what was thrown away: at the bank it still moved the money. A move between these two already has the other one on its other side.
  const moved = new Map<string, Partial<Txn>>(cameFrom(from, txns.filter((t) => t.kind !== 'move' || (t.accountId !== to && t.toId !== to)))
    // Whatever was before the start of the one is not before that of the other.
    .map((t) => [t.id, t.toId === from ? { toId: to } : { accountId: to, ...(t.early ? { early: undefined } : {}) }]));
  const all = new Map(moved);
  const add = (t: Txn, patch: Partial<Txn>): void => void all.set(t.id, { ...all.get(t.id), ...patch });
  for (const { stay, go } of sameThings(txns.map((t) => ({ ...t, ...moved.get(t.id) }) as Txn), (byHand, told) => moved.has(told.id) && !moved.has(byHand.id))) {
    for (const [t, patch] of stay) add(t, patch);
    for (const t of go) add(t, { deleted: true, sms: undefined });
  }
  return txns.flatMap((t): [Txn, Partial<Txn>][] => (all.has(t.id) ? [[t, all.get(t.id)!]] : []));
}

/**
 * Names for a new account and its messages, made from what stands in the first of them, so that two devices that meet the same bank
 * give it the same ones. They lie on the disk in the clear, so they are so short that thousands of numbers would lead to each.
 */
export function idsFor({ brand, mark, frame }: Pick<Reading, 'brand' | 'mark' | 'frame'>): { account: string; feed: string } | null {
  if (brand === null && mark === null) return null;
  const short = (text: string): string => keyOf(text).slice(-4);
  const own = short(`${brand ?? ''}|${mark ?? ''}`);
  return { account: `acc-${own}`, feed: `feed-${own}-${short(frame)}` };
}
