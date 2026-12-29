import { type Bytes, decode, encode, open, seal } from './crypto.ts';
import { type Disk, readOne, readRows, writeAll } from './db.ts';

/** A picture that belongs to a note. The picture itself lies apart, so that a list of notes is read at once. */
export interface Shot { id: string; width: number; height: number }

/** What helps to find a mistake: the version, the device, and what happened last. Never a name or an amount. */
export interface Facts { app: string; device: string; view: string; counts: string; trail: readonly string[] }

/** Something about the app itself: what went wrong in it, or what it could do better. */
export interface Note {
  id: string;
  kind: 'problem' | 'idea';
  text: string;
  /** The part of the app it is about, when it was written from there. */
  place?: string;
  at: number;
  pictures: readonly Shot[];
  facts: Facts;
  /** When it went out in a file. */
  given?: number;
}

/* The first byte says how the rest is kept. Before the app is really used there is no key to lock anything with. */
const PLAIN = 0;
const LOCKED = 1;
type Key = CryptoKey | null;
const label = { note: (id: string) => `note:${id}`, shot: (id: string) => `shot:${id}` };

const marked = (how: number, bytes: Bytes): Bytes => {
  const out = new Uint8Array(1 + bytes.length);
  out[0] = how;
  out.set(bytes, 1);
  return out;
};
const keep = async (key: Key, bytes: Bytes, name: string): Promise<Bytes> => (key ? marked(LOCKED, await seal(key, bytes, name)) : marked(PLAIN, bytes));
async function get(key: Key, kept: Bytes, name: string): Promise<Bytes | null> {
  const bytes = kept.subarray(1);
  if (kept[0] === PLAIN) return bytes.slice();
  return key ? open(key, bytes, name).catch(() => null) : null;
}

/** The pictures by their names, ready to be written. */
const keepShots = async (key: Key, pictures: ReadonlyMap<string, Bytes>): Promise<Record<string, Bytes>> =>
  Object.fromEntries(await Promise.all([...pictures].map(async ([id, bytes]) => [id, await keep(key, bytes, label.shot(id))] as const)));

/** `gone` are the pictures that were taken off the note. */
export async function saveNote(db: Disk, key: Key, note: Note, pictures: ReadonlyMap<string, Bytes>, gone: readonly string[] = []): Promise<void> {
  const shots = await keepShots(key, pictures);
  await writeAll(db, [[note.id, await keep(key, encode(note), label.note(note.id))]], { ...shots, ...Object.fromEntries(gone.map((id) => [id, undefined])) });
}

export async function pictureOf(db: Disk, key: Key, id: string): Promise<Bytes | null> {
  const kept = await readOne(db, id) as Bytes | undefined;
  return kept ? get(key, kept, label.shot(id)) : null;
}

export const removeNote = (db: Disk, note: Note): Promise<void> =>
  writeAll(db, [[note.id, undefined]], Object.fromEntries(note.pictures.map((p) => [p.id, undefined])));

/** The newest first. What was written while there was no key yet is locked now. */
export async function loadNotes(db: Disk, key: Key): Promise<Note[]> {
  const notes: Note[] = [];
  for (const [id, kept] of await readRows(db)) {
    const bytes = await get(key, kept, label.note(id));
    if (!bytes) continue;
    const note = decode(bytes) as Note;
    notes.push(note);
    if (!key || kept[0] !== PLAIN) continue;
    const pictures = new Map<string, Bytes>();
    for (const p of note.pictures) {
      const shot = await pictureOf(db, null, p.id);
      if (shot) pictures.set(p.id, shot);
    }
    await saveNote(db, key, note, pictures);
  }
  return notes.sort((a, b) => b.at - a.at);
}
