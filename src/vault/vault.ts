import { isWhole, type Rec } from '../core/model.ts';
import { type Bytes, dataKey, decode, encode, fromB64, open, passKey, passLength, random, ROUNDS, seal, toB64 } from './crypto.ts';
import { type Disk, readLocal, readRows, writeAll } from './db.ts';

/** The passcode, or Face ID, did not open the lock. */
export class WrongPass extends Error {}

/** Not a backup of this app, or a damaged one. */
export class BadFile extends Error {
  readonly newer: boolean;
  constructor(newer = false) {
    super(newer ? 'made by a newer version' : 'bad file');
    this.newer = newer;
  }
}

/** Kept beside the data in the clear. The data key inside it is locked with the passcode. */
export interface Head {
  app: 'jib';
  v: 1;
  vaultId: string;
  salt: string;
  rounds: number;
  key: string;
}

/** An open lock. `id` is shared by all devices that started from one file; `device` is not. */
export interface Vault {
  id: string;
  device: string;
  key: CryptoKey;
}

const label = { key: (id: string) => `key:${id}`, row: (id: string) => `row:${id}`, file: (id: string) => `file:${id}` };
const hex = (length: number): string => [...random(length)].map((b) => b.toString(16).padStart(2, '0')).join('');

async function lockKey(raw: Bytes, pass: string, vaultId: string, rounds: number): Promise<Head> {
  const salt = random(16);
  const sealed = await seal(await passKey(pass, salt, rounds), raw, label.key(vaultId));
  return { app: 'jib', v: 1, vaultId, salt: toB64(salt), rounds, key: toB64(sealed) };
}

async function unlockKey(head: Omit<Head, 'v'>, pass: string): Promise<Bytes> {
  // Safari cannot even begin with an empty one.
  if (!passLength(pass)) throw new WrongPass();
  const key = await passKey(pass, fromB64(head.salt), head.rounds);
  try {
    return await open(key, fromB64(head.key), label.key(head.vaultId));
  } catch {
    throw new WrongPass();
  }
}

async function headOf(db: Disk): Promise<{ head: Head; device: string } | null> {
  const local = await readLocal(db);
  return local.head ? { head: local.head as Head, device: local.device as string } : null;
}

export const hasVault = async (db: Disk): Promise<boolean> => (await headOf(db)) !== null;

/** The bare data key. Asked for only to lock it again in another way. */
export async function rawKey(db: Disk, pass: string): Promise<Bytes> {
  return unlockKey((await headOf(db))!.head, pass);
}

export async function vaultFrom(db: Disk, raw: Bytes): Promise<Vault> {
  const own = (await headOf(db))!;
  return { id: own.head.vaultId, device: own.device, key: await dataKey(raw) };
}

/** Makes the lock and writes it together with the first records, so there is never one without the other. */
export async function createVault(
  db: Disk, pass: string, rounds = ROUNDS, first: (device: string) => Rec[] = () => [],
): Promise<Vault> {
  const raw = random(32);
  return begin(db, await lockKey(raw, pass, hex(8), rounds), raw, first);
}

async function begin(db: Disk, head: Head, raw: Bytes, first: (device: string) => readonly Rec[]): Promise<Vault> {
  if (await hasVault(db)) throw new Error('already in use');
  const vault: Vault = { id: head.vaultId, device: hex(4), key: await dataKey(raw) };
  await writeAll(db, await sealAll(vault, first(vault.device)), { head, device: vault.device });
  return vault;
}

export const openVault = async (db: Disk, pass: string): Promise<Vault> => vaultFrom(db, await rawKey(db, pass));

/** Locks the same data key with a new passcode. Nothing else has to be written again. */
export async function changePass(db: Disk, from: string, to: string, rounds = ROUNDS): Promise<void> {
  const raw = await rawKey(db, from);
  await writeAll(db, [], { head: await lockKey(raw, to, (await headOf(db))!.head.vaultId, rounds) });
}

const sealAll = (vault: Vault, records: readonly Rec[]): Promise<[string, Bytes][]> =>
  Promise.all(records.map(async (r): Promise<[string, Bytes]> => [r.id, await seal(vault.key, encode(r), label.row(r.id))]));

export async function saveRecords(db: Disk, vault: Vault, records: readonly Rec[]): Promise<void> {
  await writeAll(db, await sealAll(vault, records));
}

export async function loadRecords(db: Disk, vault: Vault): Promise<{ records: Rec[]; broken: number }> {
  const rows = await readRows(db);
  const opened = await Promise.all(rows.map(async ([id, bytes]) => {
    try {
      const record = decode(await open(vault.key, bytes, label.row(id)));
      return isWhole(record) ? record : null;
    } catch {
      return null;
    }
  }));
  const records = opened.filter((r) => r !== null);
  return { records, broken: rows.length - records.length };
}

/** Files have a version of their own. The first app does not know what is in one of the second, and refuses it. */
const FILE = 2;
interface BackupFile extends Omit<Head, 'v'> { v: 1 | typeof FILE; data: string }

/** Everything in one locked text file. It is both the backup and the way to bring data to another device. */
export async function makeFile(db: Disk, vault: Vault, records: readonly Rec[]): Promise<string> {
  const { head } = (await headOf(db))!;
  const file: BackupFile = { ...head, v: FILE, data: toB64(await seal(vault.key, encode(records), label.file(head.vaultId))) };
  return JSON.stringify(file);
}

function parseFile(text: string): BackupFile {
  let file: BackupFile;
  try {
    file = JSON.parse(text.replace(/^\uFEFF/, '').trim());
  } catch {
    throw new BadFile();
  }
  if (file?.app !== 'jib') throw new BadFile();
  if (file.v !== 1 && file.v !== FILE) throw new BadFile(file.v > FILE);
  if (![file.vaultId, file.salt, file.key, file.data].every((x) => typeof x === 'string')) throw new BadFile();
  return file;
}

async function readData(file: BackupFile, key: CryptoKey): Promise<Rec[]> {
  try {
    const records = decode(await open(key, fromB64(file.data), label.file(file.vaultId)));
    if (Array.isArray(records)) return records as Rec[];
  } catch { /* reported below */ }
  throw new BadFile();
}

/** The records in a backup file, whole or not. A file of the same family needs no passcode; any other asks for its own. */
export async function openFile(text: string, how: { vault: Vault; pass?: string }): Promise<Rec[]> {
  const file = parseFile(text);
  if (file.vaultId === how.vault.id) return readData(file, how.vault.key);
  if (!how.pass) throw new WrongPass();
  return readData(file, await dataKey(await unlockKey(file, how.pass)));
}

/** First run on a second device: takes over the lock and the data of a backup file. */
export async function adoptFile(db: Disk, text: string, pass: string): Promise<{ vault: Vault; records: Rec[] }> {
  const file = parseFile(text);
  const raw = await unlockKey(file, pass);
  const records = await readData(file, await dataKey(raw));
  const { data: _data, ...head } = file;
  return { vault: await begin(db, { ...head, v: 1 }, raw, () => records), records };
}
