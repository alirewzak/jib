import type { Rial } from './money.ts';
import type { Day, Month } from './shamsi.ts';

/** An earlier version of a record, kept so that nothing is lost when two devices change the same thing. */
export type Past = Record<string, unknown> & { updatedAt: number; by: string };

interface Base {
  id: string;
  updatedAt: number;
  /** The device that made this version. */
  by: string;
  deleted?: true;
  past?: Past[];
}

export interface Account extends Base {
  type: 'account';
  name: string;
  /** Money in the account at the moment it was added. */
  opening: Rial;
  /** That moment, as `YYYY-MM-DD HH:mm`. */
  openedAt: string;
  active: boolean;
  order: number;
}

export interface Category extends Base {
  type: 'category';
  name: string;
  icon: string;
  essential: boolean;
  order: number;
  hidden?: true;
  /** A limit holds from its month on, until a later one replaces it. Null means no limit from that month. */
  limits: Record<Month, Rial | null>;
}

export type Source = 'salary' | 'family' | 'gift' | 'sale' | 'refund' | 'other';

export interface Txn extends Base {
  type: 'txn';
  /** Money spent, money that came in, or money moved between the user's own accounts. */
  kind: 'out' | 'in' | 'move';
  accountId: string;
  /** Destination of a move. */
  toId?: string;
  amount: Rial;
  /** Bank fee of a move; it counts as spending. */
  fee?: Rial;
  day: Day;
  time: string;
  /** When a move arrived, as `YYYY-MM-DD HH:mm`, as told by the message of that side. Without it, in the same minute in which it left. */
  toAt?: string;
  /** What it was spent on. An `out` without a category is still unnamed. */
  categoryId?: string;
  /** Where it came from. An `in` without a source is still unnamed. */
  source?: Source;
  note?: string;
  /** Was already part of the opening balance, so it counts as spending but not against the balance. */
  early?: true;
  /** Keys of the bank messages this item stands for. In a move, that of the side the money left comes first. */
  sms?: string[];
  /** What the bank said was left in the account right after this. */
  left?: Rial;
  /** The same for the account a move goes to. */
  toLeft?: Rial;
  /** Part of what several people share. `amount` is then only what the user paid; it is 0, without an account, when others did. */
  shared?: Shared;
  createdAt: number;
}

/** The user, among the people of a group. */
export const ME = 'me';

/** Who paid how much of something, and for whom it was. Both add up to the same. */
export interface Shared {
  group: string;
  paid: Record<string, Rial>;
  parts: Record<string, Rial>;
  /** Money that one of them gave to another: nothing was bought. */
  back?: true;
}

export interface Person { id: string; name: string }

/** People who share costs: on a journey, at lunch, in a flat, or two who lend each other money. */
export interface Group extends Base {
  type: 'group';
  name: string;
  icon: string;
  /** The user is always one of them. */
  people: Person[];
  createdAt: number;
  /** Put away. */
  done?: true;
}

/** What is written around a number: enough to find it again in the next message. */
export interface Place {
  before: string;
  after: string;
  /** How many numbers before it look just the same. */
  nth?: number;
}

/** How one sender writes its messages, learned from one where the user showed what is what. */
export interface Shape {
  amount: Place;
  /** Null when the user said that what looks like it is something else. The same for the mark. */
  balance?: Place | null;
  mark?: Place | null;
  /** The numbers are in toman, though nothing beside them says so. */
  toman?: true;
  /** Words that tell the direction for this sender. */
  ways: { words: string; way: 'in' | 'out' }[];
}

/** A sender whose messages tell what happened to one account. */
export interface Feed extends Base {
  type: 'feed';
  accountId: string;
  /** The name at the top of its messages. */
  brand?: string;
  /** The number that stands for the account in them. */
  mark?: string;
  /** The word right before what is left, letter for letter, for the filter of the phone. */
  word?: string;
  frame: string;
  shape?: Shape;
}

export type Rec = Account | Category | Txn | Feed | Group;

/** Whether something that was read has what every page needs. A single odd one would take the whole page away. */
export function isWhole(it: unknown): it is Rec {
  const r = it as Rec | null;
  if (typeof r !== 'object' || !r || typeof r.id !== 'string' || !Number.isFinite(r.updatedAt)) return false;
  switch (r.type) {
    case 'txn': return ['in', 'out', 'move'].includes(r.kind) && Number.isSafeInteger(r.amount) && typeof r.accountId === 'string' && /^\d{4}-\d\d-\d\d$/.test(r.day) && typeof r.time === 'string';
    case 'account': return typeof r.name === 'string' && Number.isSafeInteger(r.opening) && typeof r.openedAt === 'string';
    case 'category': return typeof r.name === 'string' && typeof r.limits === 'object' && r.limits !== null;
    case 'group': return typeof r.name === 'string' && Array.isArray(r.people);
    case 'feed': return typeof r.accountId === 'string' && typeof r.frame === 'string';
    default: return false;
  }
}

export const CASH_ID = 'acc-cash';
export const MISC_ID = 'cat-misc';
/** Things bought to sell again. The money leaves the pocket, but it is not everyday spending and never has a limit. */
export const RESALE_ID = 'cat-resale';

/** Fixed ids, so that two devices that start separately still agree on these. */
export const DEFAULT_CATEGORIES: ReadonlyArray<Pick<Category, 'id' | 'name' | 'icon' | 'essential'>> = [
  { id: 'cat-food', name: 'خوراکِ خانه', icon: 'basket', essential: true },
  { id: 'cat-ride', name: 'رفت‌وآمد', icon: 'car', essential: true },
  { id: 'cat-cafe', name: 'شام و کافه', icon: 'coffee', essential: false },
  { id: 'cat-friends', name: 'دوستان', icon: 'users', essential: false },
  { id: 'cat-family', name: 'خانواده', icon: 'home-heart', essential: true },
  { id: 'cat-health', name: 'سلامت', icon: 'health', essential: true },
  { id: 'cat-gym', name: 'باشگاه', icon: 'dumbbell', essential: false },
  { id: 'cat-clothes', name: 'لباس', icon: 'shirt', essential: false },
  { id: 'cat-net', name: 'اینترنت و اشتراک', icon: 'wifi', essential: true },
  { id: 'cat-gift', name: 'هدیه', icon: 'gift', essential: false },
  { id: MISC_ID, name: 'متفرقه', icon: 'shapes', essential: false },
  { id: RESALE_ID, name: 'خرید برای فروش', icon: 'package', essential: false },
];

export const SOURCES: ReadonlyArray<{ id: Source; name: string; icon: string }> = [
  { id: 'salary', name: 'حقوق', icon: 'briefcase' },
  { id: 'family', name: 'پدر و خانواده', icon: 'home-heart' },
  { id: 'gift', name: 'هدیه', icon: 'gift' },
  { id: 'sale', name: 'فروش', icon: 'tag' },
  { id: 'refund', name: 'برگشتِ پولِ خرید', icon: 'undo' },
  { id: 'other', name: 'چیزِ دیگر', icon: 'shapes' },
];

/** Offered on the first run; the user taps the ones they have. */
export const BANKS: readonly string[] = [
  'ملی', 'ملت', 'صادرات', 'تجارت', 'سپه', 'بلو', 'سامان', 'پاسارگاد', 'پارسیان', 'مهر ایران', 'رسالت', 'کشاورزی', 'مسکن', 'رفاه',
  'اقتصاد نوین', 'شهر', 'سینا', 'کارآفرین', 'خاورمیانه', 'گردشگری', 'پست بانک', 'ویپاد', 'دیجی‌پی',
];
