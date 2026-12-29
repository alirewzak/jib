import { cell, isCovered } from './ui.ts';

/** A function that switches to a newer version, once one has been downloaded. */
export const update = cell<(() => void) | null>(null);

const CHECK_EVERY = 6 * 3_600_000;

/** Makes the app open without internet, and notices new versions without ever reloading by itself. */
export async function startOffline(): Promise<void> {
  if (!('serviceWorker' in navigator)) return;
  const registration = await navigator.serviceWorker.register('./sw.js');
  /** The user of this window has asked for it. */
  let asked = false;
  const offerUpdate = (): void => {
    // Only when an older version is at work. The very first one takes over by itself; Safari tells of it so late that it already looks like a controller.
    const { waiting, active } = registration;
    if (waiting && active) {
      update.set(() => {
        asked = true;
        waiting.postMessage('switch');
      });
    }
  };
  offerUpdate();
  registration.addEventListener('updatefound', () => {
    registration.installing?.addEventListener('statechange', offerUpdate);
  });

  let first = !navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    const isFirst = first;
    first = false;
    if (asked || (!isFirst && !isCovered())) location.reload();
    // Another window has asked for it, and in this one something is being typed. Or nobody has.
    else if (!isFirst) update.set(() => location.reload());
  });

  let checked = Date.now();
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || Date.now() - checked < CHECK_EVERY) return;
    checked = Date.now();
    registration.update().catch(() => { /* offline: the next time will do */ });
  });
}
