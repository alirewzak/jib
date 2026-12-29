import { useRef, useSyncExternalStore } from 'react';
import type { Rial } from '../core/money.ts';
import type { Day, Month } from '../core/shamsi.ts';
import { isApple } from './platform.ts';

/** One shared value that components can follow. */
export function cell<T>(initial: T) {
  let value = initial;
  const listeners = new Set<() => void>();
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  };
  return {
    get: () => value,
    set(next: T) {
      value = next;
      for (const listener of listeners) listener();
    },
    follow: subscribe,
    use: () => useSyncExternalStore(subscribe, () => value),
  };
}

/** What is already known about a shared cost when its sheet opens. */
export interface CostDraft {
  /** Money given back, from one to the other. */
  back?: boolean;
  from?: string;
  to?: string;
  amount?: Rial;
  accountId?: string;
  day?: Day;
  time?: string;
  /** The user chose that hour. */
  timed?: boolean;
  /** It was before the balance was typed in. */
  early?: boolean;
  note?: string;
  categoryId?: string;
  /** Whether the money went or came, when the user has just said that of something that was already written down. */
  way?: 'in' | 'out';
}

/** A cost that several people share: a new one, an old one, or an item that turns out to be one. `naming` goes on asking about nameless items, these first. */
export interface CostStart { id?: string; draft?: CostDraft; naming?: readonly string[] }

export type SheetState =
  | { kind: 'entry'; id?: string; day?: Day }
  /** Asks what was what: these items first, then whatever else has no name. */
  | { kind: 'name'; first?: readonly string[] }
  | { kind: 'category'; id?: string; month: Month }
  /** With `told` it starts from what the bank said was left. */
  | { kind: 'account'; id?: string; told?: true }
  | { kind: 'limits'; month: Month }
  /** Messages of a bank: one that nobody knows yet, or a place to paste one. */
  | { kind: 'sms' }
  /** The messages of this account were just connected, for the first time. */
  | { kind: 'joined'; id: string; first: readonly string[] }
  | { kind: 'feed'; id: string }
  /** How the phone is set up for messages with this word; without one, for what is not finished yet. */
  | { kind: 'guide'; word?: string }
  /** People who share costs. With a cost they are made for that one, and it comes next. */
  | { kind: 'group'; id?: string; cost?: CostStart }
  | ({ kind: 'cost'; group?: string } & CostStart)
  /** Of the settings: another passcode, opening with the face, throwing everything away, and the passcode of a file. */
  | { kind: 'pass' | 'face' | 'wipe' }
  | { kind: 'file'; text: string };

export const sheet = cell<SheetState | null>(null);

/** A note about the app itself: an old one, or a new one about the part of the app it was opened from. */
export interface NoteStart { id?: string; place?: string }
/** It lies above an open sheet and does not take its place, so that nothing that was typed there is lost. */
export const noting = cell<NoteStart | null>(null);
/** Whether something lies above the page, where something may be typed. */
export const isCovered = (): boolean => sheet.get() !== null || noting.get() !== null;

/** `way` is what the button for `undo` says when it does not take something back. */
export interface ToastState { id: number; text: string; warn: boolean; icon?: string; undo?: () => void; way?: string }
export const toast = cell<ToastState | null>(null);
let said = 0;
export const say = (text: string, more: Partial<ToastState> = {}): void => toast.set({ id: ++said, text, warn: false, ...more });

/** What there is to say when one of the two is closed as it is, because something that was typed in it is not saved. */
const unsaved = { sheet: '', note: '' };
/** What was closed like that. For as long as the way back is offered it stays out of sight, just as it was. */
export const kept = cell<SheetState | NoteStart | null>(null);
let offer: { toast: ToastState | null; which: keyof typeof unsaved } | null = null;
toast.follow(() => {
  if (!offer || toast.get() === offer.toast) return;
  offer = null;
  kept.set(null);
});
/** Something else has been said about this item meanwhile. What was typed about it before would now take that away again. */
export function forgetKept(id: string): void {
  const was = kept.get();
  if (was && 'id' in was && was.id === id) toast.set(null);
}
export function setUnsaved(which: keyof typeof unsaved, words: string): void {
  unsaved[which] = words;
  // The way back would now throw away what is being typed.
  if (words && offer?.which === which) toast.set(null);
}
function shut(which: keyof typeof unsaved): void {
  const words = unsaved[which];
  unsaved[which] = '';
  const [was, reopen] = which === 'note' ? [noting.get(), () => openNote(was as NoteStart)] : [sheet.get(), () => openSheet(was as SheetState)];
  (which === 'note' ? noting : sheet).set(null);
  if (!was || !words) return;
  say(words, { undo: reopen });
  offer = { toast: toast.get(), which };
  kept.set(was);
}

// Where there is a button for going back, an open sheet has a place of its own in the history, so that going back closes
// the sheet and leaves the page where it was. An iPhone has no such button. There every place in the history only means
// that a swipe along the edge brings up a picture of an old page, so on an iPhone the app keeps to one place.
let placed = false;
/** A step back that was asked for below and has not arrived yet. */
let stepping = 0;
/** The page that was asked for in the meantime. That step would undo it, so it waits for the step. */
let next = '';
function stepped(): void {
  clearTimeout(stepping);
  stepping = 0;
  if (next) location.hash = next;
  next = '';
}
const takePlace = (): void => {
  history.pushState(null, '');
  placed = true;
};
export function openSheet(next: SheetState): void {
  if (!placed && !isApple) takePlace();
  sheet.set(next);
}
/** Gives the place back, once nothing lies over the page any more. */
function leavePlace(): void {
  if (!placed || isCovered()) return;
  placed = false;
  clearTimeout(stepping);
  stepping = window.setTimeout(stepped, 600);
  history.back();
}
export function closeSheet(): void {
  shut('sheet');
  leavePlace();
}
export function openNote(start: NoteStart): void {
  if (!placed && !isApple) takePlace();
  noting.set(start);
}
export function closeNote(): void {
  shut('note');
  leavePlace();
}
addEventListener('popstate', () => {
  if (stepping) stepped();
  else {
    placed = false;
    shut(noting.get() ? 'note' : 'sheet');
  }
  // Another sheet was opened before the step arrived, or there is one below what was just closed: it gets its place back.
  if (isCovered()) takePlace();
});

/** Runs one save at a time, and closes the sheet only after it worked, or goes on to what the work returned. When it fails, what was typed is still there. */
export function useSave(): (work: () => Promise<void | (() => void)>) => void {
  const busy = useRef(false);
  return (work) => {
    if (busy.current) return;
    busy.current = true;
    work().then((next) => {
      setUnsaved(noting.get() ? 'note' : 'sheet', '');
      (next ?? closeSheet)();
    }, () => void (busy.current = false));
  };
}

/** The last money that went into the pocket or out of it, so that the first page can show it happen. */
export interface Moved { key: string; way: 'in' | 'out'; amount: number; icon: string }
export const moved = cell<Moved | null>(null);

/** The pages that have a place in the bar, and the page of one group, which belongs to the accounts. */
export type Tab = 'home' | 'spending' | 'budget' | 'accounts' | 'settings';
export type Page = Tab | 'group';
export interface Route { page: Page; query: URLSearchParams }

const PAGES: readonly Page[] = ['home', 'spending', 'budget', 'accounts', 'settings', 'group'];
const readRoute = (): Route => {
  const [path = '', query = ''] = location.hash.replace(/^#\/?/, '').split('?');
  return { page: PAGES.find((p) => p === path) ?? 'home', query: new URLSearchParams(query) };
};

export const route = cell<Route>(readRoute());
export const useRoute = route.use;
/** The new page is there with the same tap, not a moment later. */
function arrive(): void {
  noting.set(null);
  closeSheet();
  route.set(readRoute());
  scrollTo(0, 0);
}
export function go(page: Page, query = ''): void {
  const to = `#/${page}${query && `?${query}`}`;
  if (isApple) {
    history.replaceState(null, '', to);
    return arrive();
  }
  // A link in a sheet leads on from the page below it, not from the sheet.
  if (placed) location.replace(to);
  else if (stepping) next = to;
  else location.hash = to;
}

addEventListener('hashchange', arrive);

/** A long press on the picture of the app offers to write something down at once. That was asked for once, and not each time the app is unlocked. */
export function openAsked(): void {
  if (!location.hash.endsWith('?add')) return;
  history.replaceState(null, '', '#/home');
  route.set(readRoute());
  openSheet({ kind: 'entry' });
}

/** The button in the middle of the bar. On the page of a group, what is added belongs to that group. */
export function openNew(): void {
  const { page, query } = route.get();
  const group = page === 'group' && query.get('id');
  openSheet(group ? { kind: 'cost', group } : { kind: 'entry' });
}
