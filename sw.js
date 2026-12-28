// Keeps a copy of the app on the device, so it opens without internet.
// The build replaces the next two lines with the version and the list of files.
const VERSION = '0.1.0-192a7dbc83';
const FILES = ["./","./apple-touch-icon.png","./assets/baloo-bhaijaan-2-arabic-wght-normal-C1mlNCuT.woff2","./assets/index-BEiJbKbN.js","./assets/index-ClDCiTpB.css","./assets/vazirmatn-arabic-wght-normal-DNu_iU-z.woff2","./assets/vazirmatn-latin-wght-normal-B8sBRHPO.woff2","./icon-192.png","./icon-512.png","./icon-maskable.png","./icon.svg","./licenses.txt","./manifest.webmanifest"];

const CACHE = `jib-${VERSION}`;

self.addEventListener('install', (event) => {
  // `reload` skips the browser's own cache, so a new version never keeps an old file.
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES.map((file) => new Request(file, { cache: 'reload' })))));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(names.filter((name) => name.startsWith('jib-') && name !== CACHE).map((name) => caches.delete(name))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'switch') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const kept = request.mode === 'navigate' ? await cache.match('./') : await cache.match(request, { ignoreSearch: true });
      return kept ?? fetch(request);
    }),
  );
});
