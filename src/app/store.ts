import { useSyncExternalStore } from 'react';
import type { Account, Category, Feed, Group, Rec, Txn } from '../core/model.ts';
import { CASH_ID, DEFAULT_CATEGORIES, ME } from '../core/model.ts';
import { merge, settle, touch } from '../core/merge.ts';
import type { Rial } from '../core/money.ts';
import { type Day, type Moment, now } from '../core/shamsi.ts';
import type { NewTxn } from '../core/sms.ts';
import { GAP_NOTE, isTyped, leftAfter } from '../core/typed.ts';
import { clearAll, type Disk, openDb, patchLocal, readLocal, readOne } from '../vault/db.ts';
import { addFace, hasFace, openWithFace, removeFace } from '../vault/face.ts';
import {
  adoptFile, changePass, createVault, hasVault, loadRecords, makeFile, openFile, openVault, rawKey, saveRecords, type Vault,
} from '../vault/vault.ts';
import { sampleRecords } from './sample.ts';
import { closeNote, closeSheet, go, say, toast } from './ui.ts';

/** Choices of this device only. */
export interface Prefs {
  /** Minutes away before the app locks itself. 0 locks at once. */
  lockAfter: number;
  lastBackup: number | null;
  lastAccount: string | null;
  /** Balances are covered, for when others can see the screen. */
  veil: boolean;
  /** How high the number keyboard of this phone was the last time. 0 as long as none was seen. */
  keyboard: number;
  /** Keys of bank messages the user does not want to be asked about again. */
  smsSkipped: readonly string[];
  /** The user does not want to connect messages for now. */
  smsLater: boolean;
  /** The step of setting up the phone they are at, and the words of the messages for which that is finished. */
  guideAt: number;
  guideDone: readonly string[];
  /** The phone writes passwords into its file as they are: one step of setting it up went wrong. */
  codesShown: boolean;
}

export interface State {
  phase: 'boot' | 'first' | 'locked' | 'open' | 'failed';
  /** Showing made-up data that is never stored. */
  sample: boolean;
  records: ReadonlyMap<string, Rec>;
  /** Rows that could not be opened. Never zero silently: the user is told. */
  broken: number;
  face: boolean;
  prefs: Prefs;
  today: Day;
}

const EMPTY: ReadonlyMap<string, Rec> = new Map();
const PREFS: Prefs = { lockAfter: 5, lastBackup: null, lastAccount: null, veil: false, keyboard: 0, smsSkipped: [], smsLater: false, guideAt: 0, guideDone: [], codesShown: false };

let state: State = { phase: 'boot', sample: false, records: EMPTY, broken: 0, face: false, prefs: PREFS, today: now().day };
const listeners = new Set<() => void>();
const set = (patch: Partial<State>): void => {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
};
const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export const getState = (): State => state;
export const followState = subscribe;
export const useStore = <T>(pick: (s: State) => T): T => useSyncExternalStore(subscribe, () => pick(state));

/** The live records, sorted into kinds once per change. */
export interface Data {
  accounts: Account[];
  categories: Category[];
  /** What concerns the user. What others shared among themselves is only in `shared`. */
  txns: Txn[];
  feeds: Feed[];
  /** The newest first. */
  groups: Group[];
  /** Everything that belongs to a group. */
  shared: Txn[];
  /** Every balance that somebody typed in, also those that are put away because nothing is missing any more. */
  typed: Txn[];
}

const views = new WeakMap<ReadonlyMap<string, Rec>, Data>();
export function dataOf(records: ReadonlyMap<string, Rec>): Data {
  let data = views.get(records);
  if (!data) {
    const live = [...records.values()].filter((r) => !r.deleted);
    const inOrder = (a: { order: number }, b: { order: number }): number => a.order - b.order;
    const txns = live.filter((r) => r.type === 'txn');
    data = {
      accounts: live.filter((r) => r.type === 'account').sort(inOrder),
      categories: live.filter((r) => r.type === 'category').sort(inOrder),
      txns: txns.filter((t) => !t.shared || t.amount > 0 || Boolean(t.shared.parts[ME])),
      feeds: live.filter((r) => r.type === 'feed'),
      groups: live.filter((r) => r.type === 'group').sort((a, b) => b.createdAt - a.createdAt),
      shared: txns.filter((t) => t.shared),
      typed: [...records.values()].filter((r) => r.type === 'txn').filter(isTyped),
    };
    views.set(records, data);
  }
  return data;
}
export const useData = (): Data => useStore((s) => dataOf(s.records));

let db: Disk;
let notes: Promise<Disk> | null = null;
/** Notes about the app itself lie in a place of their own. They are no money, and are in no backup. */
export const notesDisk = (): Promise<Disk> => (notes ??= openDb('jib-notes'));
let vault: Vault | null = null;
const channel = new BroadcastChannel('jib');

const device = (): string => vault?.device ?? 'sample';
/** What notes about the app are locked with. Before the app is really used there is nothing to lock them with. */
export const noteKey = (): CryptoKey | null => vault?.key ?? null;
const newId = (): string => crypto.randomUUID();

/** Records with some more of them, and with what follows from those: two windows may have written something at the same moment. */
function withAll(records: ReadonlyMap<string, Rec>, more: readonly Rec[]): Map<string, Rec> {
  const all = new Map(records);
  for (const r of more) all.set(r.id, r);
  for (const r of settle(all.values())) all.set(r.id, r);
  return all;
}

/** How many times this window has written something. */
let written = 0;

async function load(): Promise<void> {
  const [own, before] = [vault, written];
  if (!own) return;
  const { records, broken } = await loadRecords(db, own);
  // Locked in the meantime: nothing may appear on the screen any more.
  if (vault !== own) return;
  // This window has written in the meantime, and what was read does not know of it.
  if (written !== before) return load();
  set({ records: withAll(new Map(), records), broken, phase: 'open' });
}

export async function boot(): Promise<void> {
  try {
    db = await openDb();
    const local = await readLocal(db);
    set({
      prefs: { ...PREFS, ...(local.prefs as Partial<Prefs> | undefined) },
      face: await hasFace(db),
      phase: (await hasVault(db)) ? 'locked' : 'first',
    });
  } catch {
    set({ phase: 'failed' });
  }
}

/** Puts records on the disk first and on the screen after, so the screen never shows something that was not saved. */
async function save(changed: Rec[]): Promise<void> {
  const all = withAll(state.records, changed);
  const ids = new Set([...changed.map((r) => r.id), ...[...all.values()].filter((r) => r !== state.records.get(r.id)).map((r) => r.id)]);
  const records = [...ids].map((id) => all.get(id)!);
  if (!state.sample) {
    if (!vault) throw new Error('locked');
    try {
      await saveRecords(db, vault, records);
    } catch (e) {
      say('ذخیره نشد. جای خالیِ دستگاه را نگاه کن و دوباره بزن.', { warn: true });
      throw e;
    }
    channel.postMessage('changed');
  }
  written++;
  set({ records: withAll(state.records, records) });
}

const stamp = (): { id: string; updatedAt: number; by: string } => ({ id: newId(), updatedAt: Date.now(), by: device() });

export async function addTxn(t: Omit<Txn, 'type' | 'id' | 'updatedAt' | 'by' | 'createdAt'>): Promise<Txn> {
  const record: Txn = { ...t, ...stamp(), type: 'txn', createdAt: Date.now() };
  await save([record]);
  // It is written down already. When this is not, only the next guess is a worse one.
  if (t.accountId && t.accountId !== state.prefs.lastAccount) await setPrefs({ lastAccount: t.accountId }).catch(() => {});
  return record;
}

/** An account that is not saved yet. */
export function newAccount(name: string, opening: Rial, openedAt?: string): Account {
  const at = now();
  const order = 1 + Math.max(0, ...dataOf(state.records).accounts.map((a) => a.order));
  return { ...stamp(), type: 'account', name, opening, openedAt: openedAt ?? `${at.day} ${at.time}`, active: true, order };
}
export const addAccount = (name: string, opening: Rial): Promise<void> => save([newAccount(name, opening)]);

/** A connected number that is not saved yet; `old` when it is one that was known before and has shown another side of itself. */
export const newFeed = (f: Omit<Feed, 'type' | 'id' | 'updatedAt' | 'by'>, old?: Feed): Feed => (old ? touch(old, f, device()) : { ...f, ...stamp(), type: 'feed' });

/** What came out of some bank messages, and what was made for them, saved together or not at all. */
export async function recordSms(added: readonly NewTxn[], changed: readonly [Txn, Partial<Txn>][], made: readonly Rec[] = []): Promise<void> {
  const at = Date.now();
  await save([
    ...made,
    ...added.map((t, i): Txn => ({ ...t, type: 'txn', updatedAt: at, by: device(), createdAt: at + i })),
    ...changed.map(([t, patch]) => touch(t, patch, device())),
  ]);
}

export async function addCategory(c: Pick<Category, 'name' | 'icon' | 'essential' | 'limits'>): Promise<void> {
  const order = 1 + Math.max(0, ...dataOf(state.records).categories.map((x) => x.order));
  await save([{ ...c, ...stamp(), type: 'category', order }]);
}

export async function addGroup(g: Pick<Group, 'name' | 'icon' | 'people'>): Promise<Group> {
  const record: Group = { ...g, ...stamp(), type: 'group', createdAt: Date.now() };
  await save([record]);
  return record;
}

/** Changes one or more records together. */
export async function change<R extends Rec>(...changes: [record: R, patch: Partial<R>][]): Promise<void> {
  await save(changes.map(([record, patch]) => touch((state.records.get(record.id) as R | undefined) ?? record, patch, device())));
}

/** Changes an account, together with what makes it agree with what is really in it: so much more or less was there, each at its moment. */
export async function correctAccount(account: Account, patch: Partial<Account>, gaps: readonly { by: Rial; at: Moment }[]): Promise<void> {
  const old = (state.records.get(account.id) as Account | undefined) ?? account;
  const next = touch(old, patch, device());
  const more = next.opening - old.opening;
  const txns = [...state.records.values()].filter((r) => r.type === 'txn');
  // When the first balance was a mistake, so was everything that was typed in since.
  const along = more ? txns.filter((t) => t.accountId === next.id && isTyped(t)).map((t) => touch(t, { left: t.left! + more }, device())) : [];
  const known = [...withAll(new Map(txns.map((t) => [t.id, t])), along).values()].filter((r) => r.type === 'txn');
  const made: Txn[] = [];
  for (const { by, at } of gaps) {
    // It is the last word about this account, also when the clock was wrong before.
    const typed = [...known, ...made].filter((t) => t.accountId === next.id && isTyped(t));
    const [day, time] = [`${at.day} ${at.time}`, next.openedAt, ...typed.map((t) => `${t.day} ${t.time}`)].sort().at(-1)!.split(' ') as [Day, string];
    const createdAt = Math.max(Date.now(), ...typed.map((t) => t.createdAt + 1));
    const t: Txn = { ...stamp(), type: 'txn', kind: by < 0 ? 'out' : 'in', accountId: next.id, amount: Math.abs(by), day, time, note: GAP_NOTE, createdAt };
    made.push({ ...t, left: leftAfter(next, [...known, ...made], t) });
  }
  await save([next, ...along, ...made]);
}

export async function setPrefs(patch: Partial<Prefs>): Promise<void> {
  set({ prefs: { ...state.prefs, ...patch } });
  if (state.sample) return;
  await patchLocal(db, 'prefs', patch);
  channel.postMessage('prefs');
}

export const toggleVeil = (): void => void setPrefs({ veil: !state.prefs.veil });

function firstRecords(accounts: { name: string; opening: Rial }[], cash: Rial, by: string): Rec[] {
  const at = now();
  const openedAt = `${at.day} ${at.time}`;
  const base = { updatedAt: Date.now(), by };
  return [
    ...accounts.map((a, order): Account => ({ ...base, id: newId(), type: 'account', ...a, openedAt, active: true, order })),
    { ...base, id: CASH_ID, type: 'account', name: 'پولِ نقد', opening: cash, openedAt, active: true, order: accounts.length },
    ...DEFAULT_CATEGORIES.map((c, order): Category => ({ ...base, ...c, type: 'category', order, limits: {} })),
  ];
}

export async function start(pass: string, accounts: { name: string; opening: Rial }[], cash: Rial): Promise<void> {
  vault = await createVault(db, pass, undefined, (by) => firstRecords(accounts, cash, by));
  void navigator.storage?.persist?.();
  await load();
}

export async function startFromFile(text: string, pass: string): Promise<void> {
  ({ vault } = await adoptFile(db, text, pass));
  void navigator.storage?.persist?.();
  await load();
}

export async function unlock(pass: string): Promise<void> {
  vault = await openVault(db, pass);
  await load();
}

export async function unlockWithFace(): Promise<void> {
  vault = await openWithFace(db);
  await load();
}

export function lock(): void {
  if (state.sample || state.phase !== 'open') return;
  vault = null;
  closeNote();
  closeSheet();
  // What it offers belongs to a page that is not there any more.
  toast.set(null);
  set({ phase: 'locked', records: EMPTY, broken: 0 });
}

export async function newPass(from: string, to: string): Promise<void> {
  await changePass(db, from, to);
}

/** Checks the passcode now and returns the step that asks for the face, because that step needs a tap of its own. */
export async function prepareFace(pass: string): Promise<() => Promise<void>> {
  const raw = await rawKey(db, pass);
  return async () => {
    await addFace(db, raw);
    set({ face: true });
  };
}

export async function forgetFace(): Promise<void> {
  await removeFace(db);
  set({ face: false });
}

export const backupText = (): Promise<string> => makeFile(db, vault!, [...state.records.values()]);

export async function bringIn(text: string, pass?: string): Promise<{ added: number; changed: number }> {
  const theirs = await openFile(text, { vault: vault!, pass });
  const mine = [...state.records.values()];
  const merged = merge(mine, theirs);
  const before = new Map(mine.map((r) => [r.id, r]));
  await save(merged.records.filter((r) => before.get(r.id) !== r));
  return { added: merged.added, changed: merged.changed };
}

export async function wipe(): Promise<void> {
  await clearAll(db);
  // Should this fail, nobody can open them any more: their key is gone with the rest.
  await notesDisk().then(clearAll).catch(() => {});
  channel.postMessage('wiped');
  vault = null;
  set({ phase: 'first', records: EMPTY, face: false, prefs: PREFS, broken: 0 });
  startAfresh();
}

/** What comes next begins on the first page, and nothing of what was there before is offered any more. */
function startAfresh(): void {
  toast.set(null);
  go('home');
}

let ownPrefs = PREFS;
export function showSample(): void {
  ownPrefs = state.prefs;
  set({ sample: true, phase: 'open', records: new Map(sampleRecords(state.today).map((r) => [r.id, r])) });
}

export function leaveSample(): void {
  // What was chosen while looking around belongs to the sample.
  set({ sample: false, phase: 'first', records: EMPTY, prefs: ownPrefs });
  startAfresh();
}

channel.onmessage = ({ data }) => {
  if (data === 'wiped') return location.reload();
  if (state.sample) return;
  if (data !== 'prefs') return void load();
  void readOne(db, 'prefs').then((prefs) => set({ prefs: { ...PREFS, ...(prefs as Partial<Prefs> | undefined) } }), () => {});
};

/** Keeps the date right in an app that stays open, and locks it when nobody is there. */
export function watch(): () => void {
  let awaySince = 0;
  let lastTouch = Date.now();
  const minutes = (since: number): number => (Date.now() - since) / 60_000;
  const tick = (): void => {
    const { day } = now();
    if (day !== state.today) set({ today: day });
    if (!document.hidden && minutes(lastTouch) >= Math.max(state.prefs.lockAfter, 5)) lock();
  };
  const seen = (): void => {
    if (document.hidden) {
      awaySince = Date.now();
      if (state.prefs.lockAfter === 0) lock();
    } else {
      if (awaySince && minutes(awaySince) >= state.prefs.lockAfter) lock();
      lastTouch = Date.now();
      tick();
    }
  };
  const touched = (): void => void (lastTouch = Date.now());
  const timer = setInterval(tick, 20_000);
  document.addEventListener('visibilitychange', seen);
  for (const type of ['pointerdown', 'keydown', 'scroll']) addEventListener(type, touched, { passive: true, capture: true });
  return () => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', seen);
    for (const type of ['pointerdown', 'keydown', 'scroll']) removeEventListener(type, touched, { capture: true });
  };
}
