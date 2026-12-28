// Draws the PNG icons from public/icon.svg with the installed Edge.
import { chromium } from 'playwright-core';
import { readFile, writeFile } from 'node:fs/promises';

const svg = await readFile(new URL('../public/icon.svg', import.meta.url), 'utf8');
const browser = await chromium.launch({ channel: 'msedge' });
const page = await browser.newPage();
// The maskable icon is drawn smaller, because Windows and Android crop its edges.
for (const [name, size, zoom] of [
  ['icon-192.png', 192, 1], ['icon-512.png', 512, 1], ['icon-maskable.png', 512, 0.82], ['apple-touch-icon.png', 180, 1],
]) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>body{margin:0;background:#ffc93c;overflow:hidden}svg{display:block;width:${size}px;height:${size}px;transform:scale(${zoom})}</style>${svg}`);
  await writeFile(new URL(`../public/${name}`, import.meta.url), await page.screenshot());
}
await browser.close();
