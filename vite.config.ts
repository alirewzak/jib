import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

/** Which state of the code this is, so that a report about a mistake says it. */
const build = (() => {
  try {
    return execSync('git describe --always --dirty', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return 'unknown';
  }
})();

/** The built page may load only its own files and may not talk to any other address. */
const POLICY = [
  "default-src 'none'", "script-src 'self'", "style-src 'self'", "font-src 'self'", "img-src 'self'",
  "connect-src 'self'", "manifest-src 'self'", "worker-src 'self'", "base-uri 'none'", "form-action 'none'",
].join('; ');

const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));

/** Writes the list of built files, and a version made from their content, into the offline worker. */
const offline = (): Plugin => ({
  name: 'jib-offline',
  apply: 'build',
  transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: POLICY }, injectTo: 'head-prepend' }, { tag: 'meta', attrs: { name: 'referrer', content: 'no-referrer' }, injectTo: 'head-prepend' }],
  closeBundle() {
    const out = 'dist';
    const files = walk(out).filter((f) => !/sw\.js$|\.map$/.test(f)).sort();
    const hash = createHash('sha256');
    for (const f of files) hash.update(f).update(readFileSync(f));
    const list = ['./', ...files.map((f) => `./${relative(out, f).split(sep).join('/')}`).filter((f) => f !== './index.html')];
    const worker = readFileSync('public/sw.js', 'utf8')
      .replace("const VERSION = 'dev';", `const VERSION = '${version}-${hash.digest('hex').slice(0, 10)}';`)
      .replace('const FILES = [];', `const FILES = ${JSON.stringify(list)};`);
    writeFileSync(join(out, 'sw.js'), worker);
  },
});

export default defineConfig({
  base: './',
  plugins: [react(), offline()],
  define: { __VERSION__: JSON.stringify(version), __BUILD__: JSON.stringify(build) },
  build: { target: 'es2022', modulePreload: { polyfill: false } },
  server: { port: 5199, strictPort: true },
  preview: { port: 5198, strictPort: true },
  // The key work is slow on purpose, and slower still while other things run.
  test: { include: ['tests/**/*.test.ts'], testTimeout: 30_000 },
});
