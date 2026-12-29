import type { Bytes } from './crypto.ts';

/** The storage of this device. The connection is made again when the system has dropped it, as iOS does to a sleeping app. */
export interface Disk { name: string; link: IDBDatabase | null }

const STORES = ['rows', 'local'];

function connect(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => {
      for (const store of STORES) request.result.createObjectStore(store);
    };
    request.onsuccess = () => {
      const link = request.result;
      link.onversionchange = () => link.close();
      resolve(link);
    };
    request.onerror = () => reject(request.error);
  });
}

/** One transaction: everything in it happens, or nothing. It is done only once it is safely on the disk. */
function attempt<T>(link: IDBDatabase, mode: IDBTransactionMode, work: (t: IDBTransaction) => () => T): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = link.transaction(STORES, mode, { durability: 'strict' });
    t.onabort = () => reject(t.error);
    try {
      const result = work(t);
      t.oncomplete = () => resolve(result());
    } catch (e) {
      reject(e as Error);
      t.abort();
    }
  });
}

const isLost = (e: unknown): boolean => ['InvalidStateError', 'UnknownError'].includes((e as DOMException | null)?.name ?? '');

async function run<T>(disk: Disk, mode: IDBTransactionMode, work: (t: IDBTransaction) => () => T): Promise<T> {
  try {
    return await attempt(disk.link!, mode, work);
  } catch (e) {
    if (!isLost(e)) throw e;
    disk.link = await connect(disk.name);
    return attempt(disk.link, mode, work);
  }
}

/** `rows` holds one locked record per id. `local` holds what belongs to this device only. */
export const openDb = async (name = 'jib'): Promise<Disk> => ({ name, link: await connect(name) });

const entries = <T>(disk: Disk, store: string): Promise<[string, T][]> =>
  run(disk, 'readonly', (t) => {
    const keys = t.objectStore(store).getAllKeys();
    const values = t.objectStore(store).getAll();
    return () => keys.result.map((k, i) => [String(k), values.result[i] as T]);
  });

export const readRows = (disk: Disk): Promise<[string, Bytes][]> => entries<Bytes>(disk, 'rows');
export const readLocal = async (disk: Disk): Promise<Record<string, unknown>> => Object.fromEntries(await entries<unknown>(disk, 'local'));

/** One thing of this device, without reading all the others. */
export const readOne = (disk: Disk, key: string): Promise<unknown> =>
  run(disk, 'readonly', (t) => {
    const value = t.objectStore('local').get(key);
    return () => value.result as unknown;
  });

/** Writes everything or nothing. `undefined` takes away what was there. */
export const writeAll = (disk: Disk, rows: [string, Bytes | undefined][], local: Record<string, unknown> = {}): Promise<void> =>
  run(disk, 'readwrite', (t) => {
    for (const [store, all] of [['rows', rows], ['local', Object.entries(local)]] as const) {
      for (const [key, value] of all) {
        if (value === undefined) t.objectStore(store).delete(key);
        else t.objectStore(store).put(value, key);
      }
    }
    return () => undefined;
  });

/** Changes some fields of one thing of this device. What another window has written into the others stays. */
export const patchLocal = (disk: Disk, key: string, patch: object): Promise<void> =>
  run(disk, 'readwrite', (t) => {
    const store = t.objectStore('local');
    const found = store.get(key);
    found.onsuccess = () => void store.put({ ...(found.result as object | undefined), ...patch }, key);
    return () => undefined;
  });

export const clearAll = (disk: Disk): Promise<void> =>
  run(disk, 'readwrite', (t) => {
    for (const store of STORES) t.objectStore(store).clear();
    return () => undefined;
  });
