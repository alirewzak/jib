import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, test } from 'vitest';
import type { Rec, Txn } from '../src/core/model.ts';
import { type Disk, openDb, readLocal } from '../src/vault/db.ts';
import {
  adoptFile, BadFile, changePass, createVault, loadRecords, makeFile, openFile, openVault, saveRecords, WrongPass,
} from '../src/vault/vault.ts';

const txn = (id: string, extra: Partial<Txn> = {}): Txn => ({
  type: 'txn', id, updatedAt: 1, by: 'd', kind: 'out', accountId: 'bank', amount: 4_500_000, day: '1405-10-07', time: '10:00', createdAt: 1,
  note: 'شامِ خیلی محرمانه', ...extra,
});
const byId = (list: Rec[]) => [...list].sort((a, b) => (a.id < b.id ? -1 : 1));

/** The cost of a guess is stored in the lock itself, so tests can use a cheap one. */
const FAST = 1_000;

let count = 0;
let db: Disk;
beforeEach(async () => { db = await openDb(`test-${++count}`); });

describe('backup file', () => {
  test('moves everything to a new device, with the same passcode', async () => {
    const vault = await createVault(db, 'abcdef', FAST);
    const file = await makeFile(db, vault, [txn('a'), txn('b')]);
    const other = await openDb(`other-${count}`);
    const adopted = await adoptFile(other, file, 'abcdef');
    expect(byId(adopted.records)).toEqual([txn('a'), txn('b')]);
    expect(adopted.vault.id).toBe(vault.id);
    expect(adopted.vault.device).not.toBe(vault.device);
    const reopened = await openVault(other, 'abcdef');
    expect(byId((await loadRecords(other, reopened)).records)).toEqual([txn('a'), txn('b')]);
  });

  test('says nothing readable about its content', async () => {
    const vault = await createVault(db, 'abcdef', FAST);
    const file = await makeFile(db, vault, [txn('a')]);
    expect(file).not.toContain('4500000');
    expect(file).not.toContain('abcdef');
    expect(file).not.toContain('شام');
  });

  test('opens without asking for the passcode on a device of the same family', async () => {
    const vault = await createVault(db, 'abcdef', FAST);
    const file = await makeFile(db, vault, [txn('a')]);
    await changePass(db, 'abcdef', 'another', FAST);
    expect(await openFile(file, { vault })).toEqual([txn('a')]);
  });

  test('a file from a separate start asks for its own passcode', async () => {
    const mine = await createVault(db, 'abcdef', FAST);
    const other = await openDb(`other-${count}`);
    const theirs = await createVault(other, 'zzzzzz', FAST);
    const file = await makeFile(other, theirs, [txn('x')]);
    await expect(openFile(file, { vault: mine })).rejects.toBeInstanceOf(WrongPass);
    await expect(openFile(file, { vault: mine, pass: 'nope!!' })).rejects.toBeInstanceOf(WrongPass);
    expect(await openFile(file, { vault: mine, pass: 'zzzzzz' })).toEqual([txn('x')]);
  });

  test('refuses other files, cut files and changed files', async () => {
    const vault = await createVault(db, 'abcdef', FAST);
    const file = await makeFile(db, vault, [txn('a')]);
    const changed = JSON.stringify({ ...JSON.parse(file), data: JSON.parse(file).data.replace(/.{4}$/, 'AAA=') });
    for (const bad of ['', 'hello', '{}', '{"app":"other"}', file.slice(0, -40), changed]) {
      await expect(openFile(bad, { vault })).rejects.toBeInstanceOf(BadFile);
    }
  });

  test('a file made by a newer version says so', async () => {
    const vault = await createVault(db, 'abcdef', FAST);
    const newer = JSON.stringify({ ...JSON.parse(await makeFile(db, vault, [])), v: 99 });
    await expect(openFile(newer, { vault })).rejects.toMatchObject({ newer: true });
  });

  test('the first version of the app refuses a new file, and the new app reads an old one', async () => {
    // It knows nothing of shared costs and of messages, and would get the sums wrong without a word.
    const vault = await createVault(db, 'abcdef', FAST);
    const file = JSON.parse(await makeFile(db, vault, [txn('a')]));
    expect(file.v).toBe(2);
    const old = JSON.stringify({ ...file, v: 1 });
    expect(await openFile(old, { vault })).toEqual([txn('a')]);
    for (const text of [old, JSON.stringify(file)]) {
      const other = await openDb(`other-${++count}`);
      expect((await adoptFile(other, text, 'abcdef')).records).toEqual([txn('a')]);
      // What lies on the device keeps its form; only the file is another one.
      expect((await readLocal(other)).head).toMatchObject({ v: 1 });
      expect(JSON.parse(await makeFile(other, await openVault(other, 'abcdef'), [])).v).toBe(2);
    }
    for (const v of [0, '1', null]) await expect(openFile(JSON.stringify({ ...file, v }), { vault })).rejects.toMatchObject({ newer: false });
  });

  test('a row that no page could show is counted, and nothing else is lost with it', async () => {
    const vault = await createVault(db, 'abcdef', FAST);
    const bad = [{ ...txn('b'), day: undefined }, { ...txn('c'), amount: '12' }, { ...txn('d'), type: 'other' }, { id: 'e' }] as unknown as Rec[];
    await saveRecords(db, vault, [txn('a'), ...bad]);
    expect(await loadRecords(db, vault)).toEqual({ records: [txn('a')], broken: 4 });
  });

  test('a large history still fits', async () => {
    const vault = await createVault(db, 'abcdef', FAST);
    const many = Array.from({ length: 5_000 }, (_, i) => txn(`t${i}`));
    expect(await openFile(await makeFile(db, vault, many), { vault })).toHaveLength(5_000);
  });
});
