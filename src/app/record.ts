import { corrected, type Fields, noted } from '../core/change.ts';
import { alertFor, budgetOf, isUnnamed } from '../core/ledger.ts';
import { SOURCES, type Txn } from '../core/model.ts';
import { short } from '../core/money.ts';
import { type Day, monthName, monthOf } from '../core/shamsi.ts';
import { typedLater } from '../core/typed.ts';
import { addTxn, asBefore, change, type Data, dataOf, getState, recordSms, setPrefs } from './store.ts';
import { moved, say } from './ui.ts';

/** What to tell the user right after an expense: how much room its category still has. */
export function newsOf(data: Data, categoryId: string, day: Day, today: Day, added: number): { text: string; warn: boolean } {
  const month = monthOf(day);
  const row = budgetOf(data.categories, data.txns, month, today).rows.find((r) => r.category.id === categoryId);
  // How much room there was in a month that is over helps nobody any more.
  if (row && month !== monthOf(today)) return { text: `${row.category.name} برای ${monthName(month)} ثبت شد`, warn: false };
  if (!row || row.limit === null) return { text: `${row?.category.name ?? 'خرج'} ثبت شد`, warn: false };
  const { name } = row.category;
  if (row.left! < 0) return { text: `${name} ${short(-row.left!)} تومان از سقفش رد شد`, warn: true };
  const near = alertFor(row.limit, row.spent - added, row.spent) === 'near';
  return { text: `${name}: ${short(row.left!)} تومانِ دیگر جا داری`, warn: near };
}

function iconOf(t: Txn): string {
  const { groups, categories } = dataOf(getState().records);
  if (t.shared) return groups.find((g) => g.id === t.shared!.group)?.icon ?? 'pizza';
  return (t.kind === 'in' && t.source !== 'refund' ? SOURCES.find((s) => s.id === t.source) : categories.find((c) => c.id === t.categoryId))?.icon ?? 'clock';
}

/** Whether there is more or less in the pocket because of it. Not when it is older than a balance that somebody typed in, or paid by somebody else. */
function isFelt(t: Txn): boolean {
  const { records } = getState();
  const account = records.get(t.accountId);
  return t.amount > 0 && !t.early && !(account?.type === 'account' && `${t.day} ${t.time}` < account.openedAt) && !typedLater(t, t.accountId, dataOf(records).typed);
}

/** Lets the pocket show what just happened to its money; `back` when the item was taken back. */
export function showMoved(t: Txn, back = false): void {
  if (t.kind === 'move' || !isFelt(t)) return;
  moved.set({ key: `${t.id}${Date.now()}`, way: (t.kind === 'in') === back ? 'out' : 'in', amount: t.amount, icon: iconOf(t) });
}

/** Tells that something was written down, and lets the user take it back, together with what was changed along with it. */
export function sayRecorded(t: Txn, text: string, warn = false, along: readonly [Txn, Partial<Txn>][] = []): void {
  showMoved(t);
  // When it cannot be stored, the store has already said so.
  const undo = (): void => void change<Txn>([t, { deleted: true, ...(along.length ? { sms: undefined } : {}) }], ...asBefore(along)).then(() => showMoved(t, true), () => {});
  say(text, { warn, icon: t.kind === 'move' || t.shared?.back ? 'swap' : iconOf(t), undo });
}

export async function removeTxn(t: Txn): Promise<void> {
  await change<Txn>([t, { deleted: true }]);
  showMoved(t, true);
  say('پاک شد', { icon: 'trash', undo: () => void change<Txn>([t, { deleted: undefined }]).then(() => showMoved(t), () => {}) });
}

/**
 * Saves that an item is something else. Returns what the user has to know about it: that something was written beside it, or that a
 * part of it is still not explained.
 */
export async function changeTxn(old: Txn, said: Fields): Promise<string | null> {
  const { accounts, txns } = dataOf(getState().records);
  const { add, along } = corrected(old, said, crypto.randomUUID(), accounts, txns);
  await recordSms(add, along);
  const now = getState().records.get(old.id) as Txn;
  if (add.some((t) => !t.sms?.length)) return !now.deleted && isUnnamed(now) ? `ثبت شد؛ ${short(now.amount)} تومانِ دیگر هنوز اسم ندارد` : 'ثبت شد';
  if (add.length) return 'تغییر ذخیره شد؛ پیامکِ آن یکی حساب جدا شد و اسمش را می‌پرسم';
  return along.length > 1 ? 'تغییر ذخیره شد؛ پیامکِ آن یکی حساب هم همین بود' : null;
}

/** What the user writes down by hand is what a message has told already, so it gets its name from that and is not there twice. */
export async function nameTold(told: Txn, said: Fields): Promise<void> {
  const known = (key: 'note' | 'fee' | 'categoryId' | 'source'): object => ({ [key]: said[key] ?? told[key] });
  const patch: Partial<Txn> = { ...said, day: told.day, time: told.time, early: told.early, ...known('note'), ...known('fee'), ...known('categoryId'), ...known('source') };
  const { along } = corrected(told, { ...told, ...patch }, '', [], []);
  await change<Txn>(...along);
  if (said.accountId !== getState().prefs.lastAccount) await setPrefs({ lastAccount: said.accountId }, true).catch(() => {});
  say('با پیامکش یکی شد؛ دو بار حساب نمی‌شود', { icon: iconOf({ ...told, ...patch }), undo: () => void change<Txn>(...asBefore(along)).catch(() => {}) });
}

export async function recordTxn(input: Fields): Promise<void> {
  const { fields, along } = noted(input, dataOf(getState().records).txns);
  const t = await addTxn(fields, along);
  const { records, today } = getState();
  const news = t.kind === 'out' && t.categoryId
    ? newsOf(dataOf(records), t.categoryId, t.day, today, t.amount)
    : { text: t.kind === 'move' ? 'جابه‌جایی ثبت شد' : t.kind === 'in' ? `${short(t.amount)} تومان ${isFelt(t) ? 'به پولت اضافه' : 'ثبت'} شد` : 'ثبت شد؛ بعداً اسمش را می‌پرسم', warn: false };
  sayRecorded(t, news.text, news.warn, along);
}
