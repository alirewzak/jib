import { isUnnamed } from './ledger.ts';
import type { Account, Txn } from './model.ts';
import { minuteOf } from './shamsi.ts';
import { HIDDEN, type NewTxn, otherSide, retold } from './sms.ts';
import { explained, GAP_NOTE, isTyped } from './typed.ts';

/*
  What the user writes down by hand, or says about something that is written down already, is seldom all that has to be written: a
  message may have told the same, or a number that was typed in may stand behind it.
*/

/** Something that is not saved yet. */
export type Fields = Omit<NewTxn, 'id'>;
type Along = [Txn, Partial<Txn>][];

const gone: Partial<Txn> = { deleted: true, sms: undefined };

/** Something new, and what has to change with it: of a move the two messages, and a small fee that was only a guess for just this. */
export function noted(input: Fields, txns: readonly Txn[]): { fields: Fields; along: Along } {
  if (input.kind === 'move') {
    const { patch, go } = otherSide({ ...input, id: '', type: 'txn', updatedAt: 0, by: '', createdAt: 0 }, txns);
    return { fields: go.length ? { ...input, ...patch } : input, along: go.map((t) => [t, gone]) };
  }
  const guess = input.kind === 'out' && txns.find((t) => HIDDEN.test(t.id) && !t.deleted && t.accountId === input.accountId && t.day === input.day && t.amount === input.amount);
  return { fields: input, along: guess ? [[guess, { deleted: true }]] : [] };
}

/** An item is something else than what was written down. `id` is for what has to be written beside it. */
export function corrected(old: Txn, said: Fields, id: string, accounts: readonly Account[], txns: readonly Txn[]): { add: NewTxn[]; along: Along } {
  const isOther = said.shared || (['kind', 'accountId', 'toId', 'amount', 'day', 'time', 'early'] as const).some((key) => old[key] !== said[key]);
  if (isTyped(old) && isOther) {
    // What was typed in is still true. So this stands beside it, and whatever it does not explain has no name yet.
    const first = accounts.find((a) => a.id === old.accountId)?.openedAt ?? '';
    const at = explained(old, said, first) ?? { day: said.day, time: said.time };
    const { fields, along } = noted({
      kind: said.kind, accountId: said.accountId, toId: said.toId, amount: said.amount, fee: said.fee, categoryId: said.categoryId, source: said.source,
      note: said.note === GAP_NOTE ? undefined : said.note, shared: said.shared, early: said.early, ...at,
    } as Fields, txns.filter((t) => t.id !== old.id));
    return { add: [{ ...fields, id }], along: [[old, { categoryId: undefined, source: undefined, note: GAP_NOTE }], ...along] };
  }
  const { patch, add } = retold(old, said);
  const next: Partial<Txn> = { ...said, deleted: undefined, ...patch };
  const { patch: more, go } = said.kind === 'move' ? otherSide({ ...old, ...next }, txns) : { patch: {}, go: [] };
  return { add, along: [[old, { ...next, ...(go.length ? more : {}) }], ...go.map((t): Along[number] => [t, gone])] };
}

/** What the user has in mind and what a message has told may be this many minutes apart. */
const ABOUT = 30;

/**
 * What a message has told already, and may be just what the user is writing down. `isSame` when it most likely is: it has no name yet, or
 * went between the same two accounts, and the hour fits, if the user has said one.
 */
export function toldAlready(t: Pick<Txn, 'kind' | 'accountId' | 'toId' | 'amount' | 'day'> & { time?: string }, txns: readonly Txn[]): { told: Txn; isSame: boolean } | null {
  const isLikely = (x: Txn): boolean => (isUnnamed(x) || x.kind === 'move') && (t.time === undefined || Math.abs(minuteOf(x) - minuteOf({ day: t.day, time: t.time })) <= ABOUT);
  const found = txns.filter((x) => t.amount > 0 && x.sms?.length && !x.deleted && !x.shared && x.amount === t.amount && x.day === t.day
    && x.kind === t.kind && x.accountId === t.accountId && (t.kind !== 'move' || x.toId === t.toId));
  const told = found.findLast(isLikely) ?? found.at(-1);
  return told ? { told, isSame: isLikely(told) } : null;
}
