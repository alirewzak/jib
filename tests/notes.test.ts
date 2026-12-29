import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, test } from 'vitest';
import { dataKey, random } from '../src/vault/crypto.ts';
import { type Disk, openDb, readLocal, readRows } from '../src/vault/db.ts';
import { loadNotes, type Note, pictureOf, removeNote, saveNote } from '../src/vault/notes.ts';

const note = (id: string, extra: Partial<Note> = {}): Note => ({
  id, kind: 'problem', text: 'دکمه‌ی وسط را زدم و صفحه پرید', place: 'home', at: 1, pictures: [], facts: { app: '1', device: 'x', view: 'y', counts: 'z', trail: [] }, ...extra,
});
const shot = { id: 'p1', width: 2, height: 3 };
const bytes = new TextEncoder().encode('the picture itself');
const onDisk = async (db: Disk): Promise<string> =>
  [...(await readRows(db)).map(([, b]) => b), ...Object.values(await readLocal(db)) as Uint8Array[]].map((b) => new TextDecoder().decode(b)).join('\n');

let count = 0;
let db: Disk;
let key: CryptoKey;
beforeEach(async () => {
  db = await openDb(`notes-${++count}`);
  key = await dataKey(random(32));
});

describe('notes about problems and ideas', () => {
  test('are locked like everything else', async () => {
    await saveNote(db, key, note('a', { pictures: [shot] }), new Map([['p1', bytes]]));
    expect(await loadNotes(db, key)).toEqual([note('a', { pictures: [shot] })]);
    expect(await pictureOf(db, key, 'p1')).toEqual(bytes);
    const seen = await onDisk(db);
    expect(seen).not.toContain('صفحه پرید');
    expect(seen).not.toContain('the picture itself');
  });

  test('of the sample have nothing to be locked with, until the app is really used', async () => {
    await saveNote(db, null, note('a', { pictures: [shot] }), new Map([['p1', bytes]]));
    expect(await loadNotes(db, null)).toHaveLength(1);
    expect(await onDisk(db)).toContain('صفحه پرید');

    expect(await loadNotes(db, key)).toEqual([note('a', { pictures: [shot] })]);
    expect(await onDisk(db)).not.toContain('صفحه پرید');
    expect(await onDisk(db)).not.toContain('the picture itself');
    expect(await pictureOf(db, key, 'p1')).toEqual(bytes);
  });

  test('come back with the newest first, and one that cannot be opened does not hide the others', async () => {
    await saveNote(db, key, note('old', { at: 1 }), new Map());
    await saveNote(db, key, note('new', { at: 2 }), new Map());
    await saveNote(db, await dataKey(random(32)), note('of another lock', { at: 3 }), new Map());
    expect((await loadNotes(db, key)).map((n) => n.id)).toEqual(['new', 'old']);
  });

  test('leave nothing behind when they or one of their pictures are taken away', async () => {
    const other = { id: 'p2', width: 1, height: 1 };
    await saveNote(db, key, note('a', { pictures: [shot, other] }), new Map([['p1', bytes], ['p2', bytes]]));
    await saveNote(db, key, note('a', { pictures: [other] }), new Map(), ['p1']);
    expect(await pictureOf(db, key, 'p1')).toBeNull();
    expect(await pictureOf(db, key, 'p2')).toEqual(bytes);
    await removeNote(db, note('a', { pictures: [other] }));
    expect(await loadNotes(db, key)).toEqual([]);
    expect(await onDisk(db)).toBe('');
  });
});
