import { useSyncExternalStore } from 'react';

const agent = navigator.userAgent;
export const isApple = /iPhone|iPad/.test(agent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isInstalled = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
const isTouch = matchMedia('(pointer: coarse)').matches;

/** The name people know for unlocking without a passcode on this device. */
export const faceName = isApple ? 'چهره' : 'ویندوز هلو';

/** A window as on a laptop. A large phone held sideways is as wide, but not as high. */
export const wide = matchMedia('(min-width: 900px) and (min-height: 480px)');
/** Whether there is room for two columns side by side. */
export const useWide = (): boolean => useSyncExternalStore((l) => {
  wide.addEventListener('change', l);
  return () => wide.removeEventListener('change', l);
}, () => wide.matches);

interface InstallEvent extends Event { prompt(): Promise<unknown> }
let installEvent: InstallEvent | null = null;
const listeners = new Set<() => void>();
const setInstall = (e: InstallEvent | null): void => {
  installEvent = e;
  for (const listener of listeners) listener();
};
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  setInstall(e as InstallEvent);
});
addEventListener('appinstalled', () => setInstall(null));

/** A function that installs the app, when the browser allows it now. */
export function useInstall(): (() => void) | null {
  const event = useSyncExternalStore((l) => {
    listeners.add(l);
    return () => void listeners.delete(l);
  }, () => installEvent);
  return event && (() => void event.prompt().then(() => setInstall(null)));
}

let refused = false;
/**
 * Hands a file to the user: the share sheet on a phone, a download on a laptop. `no` when they turned it down. `again` when
 * the phone refused, which it does when making the file took so long that it does not count the tap any more: then it wants
 * another one. When it refuses that too, the file comes as a download.
 */
export async function giveFile(file: File): Promise<'given' | 'no' | 'again'> {
  if (isTouch && navigator.canShare?.({ files: [file] })) {
    const before = refused;
    refused = false;
    try {
      await navigator.share({ files: [file] });
      return 'given';
    } catch (e) {
      const { name } = e as Error;
      if (name === 'AbortError') return 'no';
      if (name === 'NotAllowedError' && !before) {
        refused = true;
        return 'again';
      }
    }
  }
  const url = URL.createObjectURL(file);
  const link = Object.assign(document.createElement('a'), { href: url, download: file.name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return 'given';
}

/** Hands a text to the user: the share sheet on a phone, the clipboard on a laptop. */
export async function giveText(text: string): Promise<'shared' | 'copied' | 'no'> {
  if (isTouch && navigator.canShare?.({ text })) {
    try {
      await navigator.share({ text });
      return 'shared';
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'no';
    }
  }
  return navigator.clipboard.writeText(text).then(() => 'copied' as const, () => 'no' as const);
}

/** Lets the user choose one file and returns its text. With a kind of file given, a phone goes straight to its files and does not offer photos. */
export function takeFile(accept = ''): Promise<string | null> {
  return new Promise((resolve) => {
    // Part of the page for as long as it takes: some phones forget one that is not.
    const input = Object.assign(document.createElement('input'), { type: 'file', accept, hidden: true });
    document.body.append(input);
    const done = (text: string | null): void => {
      input.remove();
      resolve(text);
    };
    input.onchange = () => void (input.files?.[0]?.text() ?? Promise.resolve(null)).then(done, () => done(null));
    input.oncancel = () => done(null);
    input.click();
  });
}
