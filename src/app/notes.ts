import type { Bytes } from '../vault/crypto.ts';
import { type Facts, loadNotes, type Note, pictureOf, removeNote, saveNote } from '../vault/notes.ts';
import { isCalm } from './motion.ts';
import { isInstalled } from './platform.ts';
import { dataOf, getState, noteKey, notesDisk } from './store.ts';
import { trail } from './trail.ts';
import { cell, say } from './ui.ts';

/** What the user wrote down about the app itself, the newest first. Known only while the app is open. */
export const notes = cell<readonly Note[]>([]);

export async function readNotes(): Promise<void> {
  const key = noteKey();
  const all = await loadNotes(await notesDisk(), key);
  // Locked in the meantime: nothing may be known any more.
  if (key === noteKey()) notes.set(all);
}
export const forgetNotes = (): void => notes.set([]);

/** How things stand right now. No name and no amount: only how much there is of everything. */
export function factsNow(): Facts {
  const { records, sample, broken } = getState();
  const { accounts, categories, txns, feeds, groups } = dataOf(records);
  return {
    app: `${__VERSION__} (${__BUILD__})${sample ? ', sample' : ''}`,
    device: navigator.userAgent,
    view: [`${innerWidth}x${innerHeight}`, `screen ${screen.width}x${screen.height} at ${devicePixelRatio}`, isInstalled ? 'installed' : 'in a browser', ...(isCalm() ? ['less movement'] : [])].join(', '),
    counts: `accounts ${accounts.length}, categories ${categories.length}, items ${txns.length}, connected ${feeds.length}, groups ${groups.length}, broken ${broken}`,
    trail: trail(),
  };
}

/** Locked with the `key` of the moment in which the user said so: the app may have locked itself since, and then there is none any more. */
export async function keepNote(note: Note, pictures: ReadonlyMap<string, Bytes>, gone: readonly string[] = [], key = noteKey()): Promise<void> {
  if (!key && getState().phase === 'locked') throw new Error('locked');
  try {
    await saveNote(await notesDisk(), key, note, pictures, gone);
  } catch (e) {
    say('ذخیره نشد. جای خالیِ دستگاه را نگاه کن و دوباره بزن.', { warn: true });
    throw e;
  }
  if (key === noteKey()) notes.set([note, ...notes.get().filter((n) => n.id !== note.id)].sort((a, b) => b.at - a.at));
}

export const pictureNow = async (id: string): Promise<Bytes | null> => pictureOf(await notesDisk(), noteKey(), id);

/** Takes a note away and gives back its pictures, in case the user wants it back. */
export async function dropNote(note: Note): Promise<Map<string, Bytes>> {
  const pictures = new Map<string, Bytes>();
  for (const { id } of note.pictures) {
    const bytes = await pictureNow(id);
    if (bytes) pictures.set(id, bytes);
  }
  await removeNote(await notesDisk(), note);
  notes.set(notes.get().filter((n) => n.id !== note.id));
  return pictures;
}

export async function markGiven(which: readonly Note[], key = noteKey()): Promise<void> {
  for (const note of which) await keepNote({ ...note, given: Date.now() }, new Map(), [], key);
}
