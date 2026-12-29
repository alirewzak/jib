import { type Group, ME, type Person, type Txn } from './model.ts';
import { type Rial, toman } from './money.ts';

/*
  People who share costs. For each cost it is written down who paid how much and for whom it was. The difference between the two,
  summed up for one person, is all that counts in the end: who has paid more than they used gets it back from those who paid less.
*/

const TOMAN = 10;

/**
 * For whom something was. Those with an amount in `fixed` have that, the others share the rest in whole tomans; what cannot be
 * divided goes to the first ones. Null when it does not add up.
 */
export function splitCost(total: Rial, among: readonly string[], fixed: Readonly<Record<string, Rial>> = {}): Record<string, Rial> | null {
  const others = among.filter((id) => fixed[id] === undefined);
  let rest = among.reduce((left, id) => left - (fixed[id] ?? 0), total);
  if (rest < 0 || !among.length || (rest > 0 && !others.length)) return null;
  const each = others.length ? Math.floor(rest / others.length / TOMAN) * TOMAN : 0;
  rest -= each * others.length;
  return Object.fromEntries(among.map((id) => {
    if (fixed[id] !== undefined) return [id, fixed[id]];
    const more = Math.min(rest, TOMAN);
    rest -= more;
    return [id, each + more];
  }));
}

export interface Standing {
  person: Person;
  paid: Rial;
  /** What was bought for this person. */
  part: Rial;
  /** What this person still gets, or owes when it is below zero. Money that was given back is counted. */
  balance: Rial;
}

export function standings(group: Group, items: Iterable<Txn>): Standing[] {
  const all = new Map(group.people.map((person): [string, Standing] => [person.id, { person, paid: 0, part: 0, balance: 0 }]));
  const of = (id: string): Standing => {
    // Taken off the list on another device in the meantime.
    if (!all.has(id)) all.set(id, { person: { id, name: '؟' }, paid: 0, part: 0, balance: 0 });
    return all.get(id)!;
  };
  for (const { shared, deleted } of items) {
    if (deleted || shared?.group !== group.id) continue;
    for (const [id, paid] of Object.entries(shared.paid)) {
      of(id).balance += paid;
      if (!shared.back) of(id).paid += paid;
    }
    for (const [id, part] of Object.entries(shared.parts)) {
      of(id).balance -= part;
      if (!shared.back) of(id).part += part;
    }
  }
  return [...all.values()];
}

/** Nobody pays less than this back. */
export const DUST: Rial = 1_000 * TOMAN;
export const isEven = (balance: Rial): boolean => Math.abs(balance) < DUST;

export interface Payment { from: string; to: string; amount: Rial }
type Balance = readonly [id: string, balance: Rial];

/** Who owes the most pays the one who gets the most, until all are even. One payment less than there are people is always enough. */
function settle(circle: readonly Balance[]): Payment[] {
  const left = new Map(circle);
  const list: Payment[] = [];
  for (;;) {
    const sorted = [...left].sort((a, b) => a[1] - b[1]);
    const [from, owes] = sorted[0] ?? ['', 0];
    const [to, gets] = sorted.at(-1) ?? ['', 0];
    const amount = Math.min(-owes, gets);
    if (amount <= 0 || (isEven(owes) && isEven(gets))) return list;
    list.push({ from, to, amount });
    left.set(from, owes + amount).set(to, gets - amount);
  }
}

/** With more people than this, looking at every possible circle would take too long. */
const MANY = 14;

/** As many circles as possible that are even among themselves: each of them saves a payment. */
function circlesOf(list: readonly Balance[]): Balance[][] {
  if (list.length > MANY) return [[...list]];
  const count = 1 << list.length;
  const sums = new Float64Array(count);
  const circles = new Uint8Array(count);
  const last = new Uint8Array(count);
  // Two of these make up one circle, so each may be off by half of what does not count.
  const closes = (set: number): boolean => Math.abs(sums[set]!) < DUST / 2;
  for (let set = 1; set < count; set++) {
    for (let i = 0; i < list.length; i++) {
      const before = set ^ (1 << i);
      if (before > set) continue;
      sums[set] = sums[before]! + list[i]![1];
      if (before === 0 || circles[before]! >= circles[set]!) [circles[set], last[set]] = [circles[before]!, i];
    }
    if (closes(set)) circles[set]!++;
  }
  const result: Balance[][] = [];
  let circle: Balance[] = [];
  for (let set = count - 1; set > 0; set ^= 1 << last[set]!) {
    if (closes(set) && circle.length) {
      result.push(circle);
      circle = [];
    }
    circle.push(list[last[set]!]!);
  }
  return [...result, circle];
}

/** Who pays whom how much so that everyone is even, with as few payments as possible. The largest one comes first. */
export function payments(balances: ReadonlyMap<string, Rial>): Payment[] {
  const list = circlesOf([...balances].filter(([, balance]) => !isEven(balance))).flatMap(settle);
  // Many small amounts that do not count alone may add up to one that does.
  const left = new Map(balances);
  for (const { from, to, amount } of list) left.set(from, left.get(from)! + amount).set(to, left.get(to)! - amount);
  if (![...left.values()].every(isEven)) list.push(...settle([...left]));
  const order = [...balances.keys()];
  return list.sort((a, b) => b.amount - a.amount || order.indexOf(a.from) - order.indexOf(b.from));
}

/** Who probably paid: the user, unless somebody else has paid the last two things alone. */
export function usualPayer(items: readonly Txn[]): string {
  const [last, before] = items
    .filter((t) => t.shared && !t.shared.back && !t.deleted)
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 2)
    .map((t) => Object.keys(t.shared!.paid));
  return last?.length === 1 && before?.length === 1 && last[0] === before[0] ? last[0]! : ME;
}

/** The group that is probably meant: the one that something was added to last. */
export function usualGroup(groups: readonly Group[], items: readonly Txn[]): Group | undefined {
  const at = new Map(groups.map((g) => [g.id, g.createdAt]));
  for (const { shared, createdAt } of items) if (shared && (at.get(shared.group) ?? Infinity) < createdAt) at.set(shared.group, createdAt);
  return groups.filter((g) => !g.done).sort((a, b) => at.get(b.id)! - at.get(a.id)!)[0];
}

/** Names typed in one go. */
export const namesIn = (text: string): string[] =>
  [...new Set(text.split(/[،,؛;\n]| و(?: |$)/).map((name) => name.replace(/\s+/g, ' ').trim()).filter(Boolean))];

/**
 * Somebody who is known from another group stays the same person, unless that person is already here. Whoever is new gets an id made
 * of the name: two devices that do not know of each other yet call the same person the same.
 */
export function personFor(typed: string, groups: readonly Group[], here: readonly Person[], newId: () => string): Person {
  const name = typed.replace(/[يى]/g, 'ی').replace(/ك/g, 'ک');
  const all = groups.flatMap((g) => g.people);
  const known = all.find((p) => p.id !== ME && p.name === name && !here.some((h) => h.id === p.id));
  if (known) return { id: known.id, name };
  const id = `p-${name}`;
  // Somebody who was called like that once may have another name by now.
  return { id: [...all, ...here].some((p) => p.id === id) ? newId() : id, name };
}

/** The whole account in words, for the others to read. */
export function letterOf(group: Group, items: readonly Txn[]): string {
  const all = standings(group, items);
  const names = new Map(all.map(({ person }) => [person.id, person.name]));
  const people = all.filter((s) => s.paid || s.part || s.balance).map(({ person: { id, name }, paid, part, balance }) => {
    const me = id === ME;
    const back = balance - paid + part;
    return [
      `${me ? 'من' : name} ${paid ? `${toman(paid)} تومان ${me ? 'دادم' : 'داد'}` : `چیزی ${me ? 'ندادم' : 'نداد'}`}؛ ${me ? 'سهمم' : 'سهمش'} ${toman(part)} بود.`,
      back ? `${toman(Math.abs(back))} پس ${back > 0 ? 'داده' : 'گرفته'}${me ? '‌ام' : ''}.` : '',
    ].filter(Boolean).join(' ');
  });
  const list = payments(new Map(all.map((s) => [s.person.id, s.balance])));
  return [
    `حسابِ «${group.name}»`,
    `روی هم ${toman(all.reduce((sum, s) => sum + s.part, 0))} تومان خرج شد.`,
    '',
    ...people,
    '',
    ...(list.length
      ? ['برای صاف شدن:', ...list.map(({ from, to, amount }) => `${from === ME ? 'من' : names.get(from)} ${toman(amount)} تومان به ${to === ME ? 'من' : names.get(to)} ${from === ME ? 'بدهم' : 'بدهد'}.`)]
      : ['همه صاف‌ایم.']),
  ].join('\n');
}
