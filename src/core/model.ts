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
  /** What it was spent on. An `out` without a category is still unnamed. */
  categoryId?: string;
  /** Where it came from. An `in` without a source is still unnamed. */
  source?: Source;
  note?: string;
  /** Was already part of the opening balance, so it counts as spending but not against the balance. */
  early?: true;
  createdAt: number;
}

export type Rec = Account | Category | Txn;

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
