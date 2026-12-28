import { cell } from './ui.ts';

/** A function that switches to a newer version, once one has been downloaded. */
export const update = cell<(() => void) | null>(null);

const CHECK_EVERY = 6 * 3_600_000;

/** Makes the app open without internet, and notices new versions without ever reloading by itself. */
export async function startOffline(): Promise<void> {
  if (!('serviceWorker' in navigator)) return;
  const registration = await navigator.serviceWorker.register('./sw.js');
  const offerUpdate = (): void => {
    const waiting = registration.waiting;
    if (waiting && navigator.serviceWorker.controller) update.set(() => waiting.postMessage('switch'));
  };
  offerUpdate();
  registration.addEventListener('updatefound', () => {
    registration.installing?.addEventListener('statechange', offerUpdate);
  });

  let switching = !navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (switching) switching = false;
    else location.reload();
  });

  let checked = Date.now();
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || Date.now() - checked < CHECK_EVERY) return;
    checked = Date.now();
    registration.update().catch(() => { /* offline: the next time will do */ });
  });
}
