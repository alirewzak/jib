import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, test } from 'vitest';
import type { Rec, Txn } from '../src/core/model.ts';
import { clearAll, type Disk, openDb, patchLocal, readLocal, readRows, writeAll } from '../src/vault/db.ts';
import { changePass, createVault, hasVault, loadRecords, openVault, saveRecords, WrongPass } from '../src/vault/vault.ts';

const txn = (id: string, extra: Partial<Txn> = {}): Txn => ({
  type: 'txn', id, updatedAt: 1, by: 'd', kind: 'out', accountId: 'bank', amount: 4_500_000, day: '1405-10-07', time: '10:00', createdAt: 1,
  note: 'شامِ خیلی محرمانه', ...extra,
});
const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
const byId = (list: Rec[]) => [...list].sort((a, b) => (a.id < b.id ? -1 : 1));

/** The cost of a guess is stored in the lock itself, so tests can use a cheap one. */
const FAST = 1_000;

let count = 0;
let db: Disk;
beforeEach(async () => { db = await openDb(`test-${++count}`); });

describe('storage of the device', () => {
  test('goes on after the system has dropped the connection, as iOS does to a sleeping app', async () => {
    const vault = await createVault(db, 'abcdef', FAST);
    db.link!.close();
    await saveRecords(db, vault, [txn('a')]);
    db.link!.close();
    expect((await loadRecords(db, vault)).records).toEqual([txn('a')]);
  });

  test('writes everything or nothing', async () => {
    await writeAll(db, [['a', new Uint8Array([1])]]);
    const cannotBeStored = (() => 0) as unknown as Uint8Array<ArrayBuffer>;
    await expect(writeAll(db, [['a', new Uint8Array([2])], ['b', cannotBeStored]])).rejects.toBeTruthy();
    expect(await readRows(db)).toEqual([['a', new Uint8Array([1])]]);
  });

  test('two windows that change different choices do not undo each other', async () => {
    const other = await openDb(db.name);
    await writeAll(db, [], { prefs: { veil: false, lockAfter: 5 } });
    await Promise.all([patchLocal(db, 'prefs', { veil: true }), patchLocal(other, 'prefs', { lastBackup: 7 }), patchLocal(db, 'prefs', { lockAfter: 1 })]);
    expect((await readLocal(db)).prefs).toEqual({ veil: true, lockAfter: 1, lastBackup: 7 });
    await patchLocal(db, 'fresh', { a: 1 });
    expect((await readLocal(db)).fresh).toEqual({ a: 1 });
  });

  test('clearing leaves nothing behind', async () => {
    await createVault(db, 'abcdef', FAST, (device) => [txn('a', { by: device })]);
    await clearAll(db);
    expect(await readRows(db)).toEqual([]);
    expect(await readLocal(db)).toEqual({});
    expect(await hasVault(db)).toBe(false);
  });
});

describe('vault', () => {
  test('what was saved comes back after locking', async () => {
    expect(await hasVault(db)).toBe(false);
    const vault = await createVault(db, 'رمزِ من ۱۲۳۴', FAST);
    await saveRecords(db, vault, [txn('a'), txn('b')]);
    expect(await hasVault(db)).toBe(true);
    const again = await openVault(db, 'رمزِ من ۱۲۳۴');
    expect(byId((await loadRecords(db, again)).records)).toEqual([txn('a'), txn('b')]);
  });

  test('the lock and the first records are written together', async () => {
    await createVault(db, 'abcdef', FAST, (device) => [txn('a', { by: device })]);
    const vault = await openVault(db, 'abcdef');
    expect((await loadRecords(db, vault)).records).toEqual([txn('a', { by: vault.device })]);
  });

  test('never replaces a lock that is already there', async () => {
    const vault = await createVault(db, 'abcdef', FAST);
    await saveRecords(db, vault, [txn('a')]);
    await expect(createVault(db, 'second', FAST)).rejects.toThrow('already in use');
    expect((await loadRecords(db, await openVault(db, 'abcdef'))).records).toEqual([txn('a')]);
  });

  test('a wrong passcode opens nothing', async () => {
    await createVault(db, 'abcdef', FAST);
    await expect(openVault(db, 'abcdeg')).rejects.toBeInstanceOf(WrongPass);
  });

  test('a real lock makes every guess expensive', async () => {
    await createVault(db, 'abcdef');
    expect((await readLocal(db)).head).toMatchObject({ rounds: 600_000 });
    await expect(openVault(db, 'abcdef')).resolves.toBeTruthy();
  });

  test('Persian and Latin digits are the same passcode', async () => {
    await createVault(db, '۱۲۳۴۵۶', FAST);
    await expect(openVault(db, ' 123456 ')).resolves.toBeTruthy();
  });

  test('nothing readable is written to the device', async () => {
    const vault = await createVault(db, 'abcdef', FAST);
    await saveRecords(db, vault, [txn('a')]);
    const rows = await readRows(db);
    expect(rows).toHaveLength(1);
    expect(text(rows[0]![1])).not.toContain('4500000');
    expect(text(rows[0]![1])).not.toContain('شام');
    const local = JSON.stringify(await readLocal(db));
    expect(local).not.toContain('abcdef');
  });

  test('saving again replaces the row and never repeats the same bytes', async () => {
    const vault = await createVault(db, 'abcdef', FAST);
    await saveRecords(db, vault, [txn('a')]);
    const first = (await readRows(db))[0]![1];
    await saveRecords(db, vault, [txn('a')]);
    const rows = await readRows(db);
    expect(rows).toHaveLength(1);
    expect(rows[0]![1]).not.toEqual(first);
  });

  test('a damaged row is reported and the others still open', async () => {
    const vault = await createVault(db, 'abcdef', FAST);
    await saveRecords(db, vault, [txn('a'), txn('b')]);
    const rows = await readRows(db);
    const hurt = new Uint8Array(rows[0]![1]);
    hurt[20]! ^= 1;
    await writeAll(db, [[rows[0]![0], hurt]]);
    const result = await loadRecords(db, vault);
    expect(result.records).toHaveLength(1);
    expect(result.broken).toBe(1);
  });

  test('a row moved under another name does not open', async () => {
    const vault = await createVault(db, 'abcdef', FAST);
    await saveRecords(db, vault, [txn('a')]);
    const rows = await readRows(db);
    await writeAll(db, [['b', rows[0]![1]]]);
    expect((await loadRecords(db, vault)).broken).toBe(1);
  });

  test('changing the passcode keeps the data and retires the old one', async () => {
    const vault = await createVault(db, 'abcdef', FAST);
    await saveRecords(db, vault, [txn('a')]);
    await expect(changePass(db, 'wrong!', 'newpass', FAST)).rejects.toBeInstanceOf(WrongPass);
    await changePass(db, 'abcdef', 'newpass', FAST);
    await expect(openVault(db, 'abcdef')).rejects.toBeInstanceOf(WrongPass);
    expect((await loadRecords(db, await openVault(db, 'newpass'))).records).toEqual([txn('a')]);
  });
});
