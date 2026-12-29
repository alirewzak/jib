import { alertFor, budgetOf } from '../core/ledger.ts';
import { SOURCES, type Txn } from '../core/model.ts';
import { short } from '../core/money.ts';
import { type Day, monthOf } from '../core/shamsi.ts';
import { typedLater } from '../core/typed.ts';
import { addTxn, change, type Data, dataOf, getState } from './store.ts';
import { moved, say } from './ui.ts';

/** What to tell the user right after an expense: how much room its category still has. */
export function newsOf(data: Data, categoryId: string, day: Day, today: Day, added: number): { text: string; warn: boolean } {
  const row = budgetOf(data.categories, data.txns, monthOf(day), today).rows.find((r) => r.category.id === categoryId);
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

/** Tells that something was written down, and lets the user take it back. */
export function sayRecorded(t: Txn, text: string, warn = false): void {
  showMoved(t);
  // When it cannot be stored, the store has already said so.
  const undo = (): void => void change<Txn>([t, { deleted: true }]).then(() => showMoved(t, true), () => {});
  say(text, { warn, icon: t.kind === 'move' || t.shared?.back ? 'swap' : iconOf(t), undo });
}

export async function removeTxn(t: Txn): Promise<void> {
  await change<Txn>([t, { deleted: true }]);
  showMoved(t, true);
  say('پاک شد', { icon: 'trash', undo: () => void change<Txn>([t, { deleted: undefined }]).then(() => showMoved(t), () => {}) });
}

export async function recordTxn(input: Parameters<typeof addTxn>[0]): Promise<void> {
  const t = await addTxn(input);
  const { records, today } = getState();
  const news = t.kind === 'out' && t.categoryId
    ? newsOf(dataOf(records), t.categoryId, t.day, today, t.amount)
    : { text: t.kind === 'move' ? 'جابه‌جایی ثبت شد' : t.kind === 'in' ? `${short(t.amount)} تومان ${isFelt(t) ? 'به پولت اضافه' : 'ثبت'} شد` : 'ثبت شد؛ بعداً اسمش را می‌پرسم', warn: false };
  sayRecorded(t, news.text, news.warn);
}
