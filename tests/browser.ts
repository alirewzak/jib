import 'fake-indexeddb/auto';
import { vi } from 'vitest';

// Just enough of a browser for the store. Has to be loaded before it.
const nothing = (): void => {};
vi.stubGlobal('location', { hash: '', replace: nothing, reload: nothing });
vi.stubGlobal('history', { pushState: nothing, replaceState: nothing, back: nothing });
vi.stubGlobal('document', { hidden: false, addEventListener: nothing, removeEventListener: nothing, documentElement: {} });
vi.stubGlobal('navigator', { userAgent: 'test', platform: 'test', maxTouchPoints: 0, storage: { persist: async () => true } });
vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: nothing }));
for (const name of ['addEventListener', 'removeEventListener', 'scrollTo']) vi.stubGlobal(name, nothing);
vi.stubGlobal('window', globalThis);
