// Uses the built app (`npm run build` first) in Edge, the way a person would.
// node e2e/run.mjs            every scenario
// node e2e/run.mjs backup     only the ones named
// All names and numbers here are made up.
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { chromium } from 'playwright-core';

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const PASS = 'made-up-pass';
const START = '2026-12-28T10:00:00+03:30'; // Monday, 7 Dey 1405

/** Serves a folder under /jib/, like GitHub Pages does. */
async function serve(root) {
  const site = { root, asked: [] };
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname;
    site.asked.push(path);
    try {
      if (!path.startsWith('/jib/')) throw new Error('outside');
      const file = join(site.root, path.slice(5) || 'index.html');
      const body = readFileSync(file);
      res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'max-age=600' }).end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((done) => server.listen(0, done));
  site.url = `http://localhost:${server.address().port}/jib/`;
  site.stop = () => new Promise((done) => { server.closeAllConnections(); server.close(done); });
  return site;
}

const latin = (text) => text.replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/٬/g, '');
const number = (text) => Number(latin(text).replace('−', '-').replace(/[^\d-]/g, ''));

class App {
  constructor(page) { this.page = page; }
  button(name, exact = false) { return this.page.getByRole('button', { name, exact }); }
  async tap(name, exact = false) { await this.button(name, exact).first().click(); }
  get sheet() { return this.page.locator('dialog[open]'); }
  async pick(name) { await this.sheet.getByRole('button', { name, exact: true }).click(); }
  /** The number on the pocket runs to its value; what is read out is exact from the start. */
  async pocket() { return number(await this.page.locator('.have').getAttribute('aria-label')); }
  async pocketSays(part) { await this.page.locator(`.have[aria-label*="${part}"]`).waitFor(); }
  async go(hash) { await this.page.evaluate((h) => { location.hash = `/${h}`; }, hash); }
  async toast(part) { await this.page.locator('.toast', { hasText: part }).waitFor(); }
  async text(selector) { return (await this.page.locator(selector).first().innerText()).replace(/\s+/g, ' '); }
  /** The patchwork leaves out words that have no room, so this reads what it holds and not what is seen. */
  async patch(name) { return (await this.page.locator('.piece', { hasText: name }).textContent()).replace(/\s+/g, ' '); }

  /** Goes to whatever has the focus, the way it is with the keyboard of a phone. */
  async type(text) { for (const k of String(text)) await this.page.keyboard.press(k); }

  async start(accounts = { 'سامان': '20000000' }, cash = '500000') {
    const { page } = this;
    await this.tap('شروع کن');
    await page.getByLabel('رمز', { exact: true }).fill(PASS);
    await page.getByLabel('تکرارِ رمز').fill(PASS);
    await this.tap('بعدی');
    for (const name of Object.keys(accounts)) await page.locator('.banks').getByRole('button', { name, exact: true }).click();
    for (const [name, amount] of Object.entries(accounts)) await page.getByLabel(`${name}، به تومان`, { exact: true }).fill(amount);
    await page.getByLabel('پولِ نقد، به تومان').fill(cash);
    await this.tap('تمام', true);
    await this.leaveFace();
  }
  async leaveFace() {
    const no = this.button('نه، با رمز');
    await no.or(this.page.locator('.purse')).first().waitFor();
    if (await no.count()) await no.click();
    await this.page.locator('.purse').waitFor();
  }
  /** Amount, then one tap on what it was. */
  async add(amount, what, kind) {
    await this.page.locator('.nav .add').click();
    if (kind) await this.pick(kind);
    await this.type(amount);
    await this.pick(what);
    await this.sheet.waitFor({ state: 'detached' });
  }
  async unlock(pass = PASS) {
    await this.page.getByLabel('رمز', { exact: true }).fill(pass);
    await this.tap('باز کن', true);
  }
}

const scenarios = {
  async start({ open }) {
    const app = await open();
    const { page } = app;
    await app.tap('شروع کن');
    await page.getByLabel('رمز', { exact: true }).fill('12345');
    await page.getByLabel('تکرارِ رمز').fill('12345');
    await app.tap('بعدی');
    await page.getByRole('alert').filter({ hasText: 'دستِ‌کم ۶' }).waitFor();
    await page.getByLabel('رمز', { exact: true }).fill(PASS);
    await app.tap('بعدی');
    await page.getByRole('alert').filter({ hasText: 'یکی نیست' }).waitFor();
    await app.tap('برگرد');
    await app.start({ 'سامان': '20000000', 'ملت': '۱۲۵۰۰۰۰' }, '');
    assert.equal(await app.pocket(), 21_250_000);
    assert.match(await app.text('.sum'), /موقعِ شروع داشتی/);

    // Two steps with a finger: amount, category. Then the change of mind.
    await page.locator('.nav .add').click();
    await app.pick('شام و کافه');
    await page.getByText('اول مبلغ را بزن').waitFor();
    await app.type('185');
    await app.pick('یعنی ۱۸۵ هزار؟');
    await page.getByText('صد و هشتاد و پنج هزار تومان').waitFor();
    await app.pick('شام و کافه');
    await app.toast('شام و کافه ثبت شد');
    assert.equal(await app.pocket(), 21_065_000);
    await app.tap('برگردان');
    await app.pocketSays('۲۱٬۲۵۰');

    // A double tap must not write twice.
    await page.locator('.nav .add').click();
    await app.type('40000');
    await app.sheet.getByRole('button', { name: 'رفت‌وآمد', exact: true }).dblclick();
    await app.sheet.waitFor({ state: 'detached' });
    assert.equal(await app.pocket(), 21_210_000);

    // Change an old item.
    await app.go('spending');
    await page.locator('.row').first().click();
    await app.sheet.getByText('چهل هزار تومان').waitFor();
    await page.locator('.amount').click();
    await page.keyboard.press('Control+a');
    await app.type('90000');
    await app.pick('لباس');
    await app.pick('ذخیره');
    await app.sheet.waitFor({ state: 'detached' });
    assert.match(await app.text('.row'), /لباس.*۹۰٬۰۰۰/);
    await page.locator('.row').first().click();
    await app.pick('پاک کن');
    await app.toast('پاک شد');
    await page.getByText('در این ماه چیزی ننوشته‌ای.').waitFor();
  },

  async incomes({ open }) {
    const app = await open();
    const { page } = app;
    await app.start();
    await app.add(3_000_000, 'خرید برای فروش');
    assert.match(await app.text('.sum'), /۳ میلیون برای فروش/);
    await app.add(3_600_000, 'فروش', 'پول آمد');
    await app.add(2_000_000, 'پدر و خانواده', 'پول آمد');
    await app.add(700_000, 'هدیه', 'پول آمد');
    assert.equal(await app.pocket(), 20_500_000 - 3_000_000 + 3_600_000 + 2_000_000 + 700_000);
    await page.locator('.sum button').first().click();
    await page.getByText('۶٫۳ میلیون تومان در دی ۱۴۰۵ آمد.').waitFor();
    assert.match(await app.text('.where'), /فروش ۳٫۶ میلیون روی هم ۳ میلیون خریدی و ۳٫۶ میلیون فروختی؛ ۶۰۰ هزار سود\./);
    assert.match(await app.text('.where'), /پدر و خانواده ۲ میلیون/);

    // Money that comes back for a purchase lowers spending instead of raising income.
    await app.go('home');
    await app.add(400_000, 'لباس');
    await page.locator('.nav .add').click();
    await app.pick('پول آمد');
    await app.type('150000');
    await app.pick('برگشتِ پولِ خرید');
    await app.pick('لباس');
    await app.sheet.waitFor({ state: 'detached' });
    assert.match(await app.patch('لباس'), /۲۵۰ هزار/);

    // Unnamed items wait until they are asked about.
    await app.add(120_000, 'بعداً می‌گویم');
    await page.getByText('۱ مورد هنوز اسم ندارد').click();
    await app.sheet.getByText('برای چی بود؟').waitFor();
    await app.pick('دوستان');
    await app.toast('همه‌ی خرج‌ها اسم دارند');
    assert.equal(await page.getByText('هنوز اسم ندارد').count(), 0);

    // Between own accounts nothing is spent but the fee.
    const before = await app.pocket();
    await page.locator('.nav .add').click();
    await app.pick('جابه‌جا کردم');
    await app.type('1000000');
    await app.sheet.getByRole('button', { name: /^کارمزد/ }).click();
    await app.type('900');
    await app.pick('تمام');
    await app.pick('ثبتِ جابه‌جایی');
    await app.toast('جابه‌جایی ثبت شد');
    assert.equal(await app.pocket(), before - 900);
  },

  async limits({ open }) {
    const app = await open();
    const { page } = app;
    await app.start();
    await app.add(2_830_000, 'خوراکِ خانه');
    await app.add(400_000, 'شام و کافه');
    await app.add(5_000_000, 'خرید برای فروش');
    assert.equal(await page.locator('.level').count(), 0);

    // A month later the app proposes limits from real spending, without the goods for sale.
    await page.clock.setSystemTime('2027-01-23T10:00:00+03:30'); // 3 Bahman
    await page.clock.runFor(21_000);
    await page.getByLabel('رمز', { exact: true }).waitFor();
    await app.unlock();
    await app.tap('پیشنهادها را ببینم');
    assert.equal(await page.getByLabel('خوراکِ خانه، به تومان').inputValue(), '۲٬۹۰۰٬۰۰۰');
    assert.equal(await page.getByLabel('خرید برای فروش، به تومان').count(), 0);
    await page.getByLabel('شام و کافه، به تومان').fill('۶۰۰۰۰۰');
    await app.tap('همین‌ها خوب است');
    await app.toast('سقف‌ها گذاشته شد');
    await page.locator('.room .say', { hasText: '۳٬۵۰۰٬۰۰۰' }).waitFor();
    await page.getByText('خرجت با روزهای ماه جور است').waitFor();

    await app.add(500_000, 'شام و کافه');
    await app.toast('شام و کافه: ۱۰۰ هزار تومانِ دیگر جا داری');
    await page.getByText('خرجت با روزهای ماه جور است').waitFor();
    await app.add(150_000, 'شام و کافه');
    await app.toast('شام و کافه ۵۰ هزار تومان از سقفش رد شد');
    await app.add(200_000, 'خوراکِ خانه');
    await page.getByText('خرجت از روزهای ماه جلو زده').waitFor();
    await app.add(4_000_000, 'خرید برای فروش');
    await page.locator('.room .say', { hasText: '۲٬۶۵۰٬۰۰۰' }).waitFor(); // untouched by goods for sale
  },

  /** Closing is seen for a moment. Nothing may get lost in that moment. */
  async sheets({ open }) {
    const app = await open();
    const { page } = app;
    await app.start();
    const add = page.locator('.nav .add');
    await add.click();
    await app.type('777');
    await page.keyboard.press('Escape');
    await add.click();
    await app.sheet.waitFor();
    assert.equal(await app.sheet.locator('.digits').count(), 0, 'the old amount came back');
    await app.type('45000');
    await app.pick('هدیه');
    await app.pocketSays('۲۰٬۴۵۵');

    // From one sheet straight into another.
    await app.add(30_000, 'بعداً می‌گویم');
    await app.tap('اسم بگذار');
    await app.pick('تغییر');
    await app.sheet.getByText('ویرایش').waitFor();
    assert.equal(await page.locator('dialog').count(), 1);
    await page.keyboard.press('Escape');
    await page.locator('dialog').waitFor({ state: 'detached' });

    // Going back closes the sheet and nothing else. The next time it goes to the page before.
    await app.go('budget');
    for (const close of [() => page.goBack(), () => page.keyboard.press('Escape'), () => page.goBack()]) {
      await page.locator('.purselet').first().click();
      await app.sheet.waitFor();
      await close();
      await page.locator('dialog').waitFor({ state: 'detached' });
      await page.locator('.purselets').waitFor({ timeout: 2_000 });
    }
    await page.goBack();
    await page.locator('.purse').waitFor();
    // A link inside a sheet leads on, and is not undone by the sheet closing.
    await app.go('budget');
    await page.locator('.purselet').first().click();
    await app.pick('خرج‌هایش');
    await page.locator('dialog').waitFor({ state: 'detached' });
    await page.waitForTimeout(200);
    await page.locator('.only').waitFor({ timeout: 2_000 });
  },

  /** The app draws no keys of its own: the keyboard of the phone comes with the sheet, and the sheet stands on it. */
  async keyboard({ open }) {
    const [height, keys, gap] = [844, 336, 7];
    const app = await open({ prepare: (page) => page.addInitScript((high) => {
      // As on an iPhone: the page stays as tall as it is, and a moment later only the part that is seen gets smaller.
      const view = Object.assign(new EventTarget(), { offsetTop: 0, offsetLeft: 0, scale: 1, up: false, comes: true });
      Object.defineProperty(view, 'height', { get: () => document.documentElement.clientHeight - (view.up ? high : 0) });
      Object.defineProperty(window, 'visualViewport', { value: view });
      const follow = () => setTimeout(() => {
        const up = view.comes && Boolean(document.activeElement?.matches('input:not([type=checkbox], [type=radio], [type=time])'));
        if (up === view.up) return;
        view.up = up;
        view.dispatchEvent(new Event('resize'));
      }, 250);
      addEventListener('focusin', follow, true);
      addEventListener('focusout', follow, true);
    }, keys) });
    const { page } = app;
    await app.start();
    const standsOn = (edge) => page.waitForFunction((want) => Math.abs(document.querySelector('dialog[open]').getBoundingClientRect().bottom - want) < 1, edge);
    const typing = () => page.evaluate(() => document.activeElement.inputMode === 'numeric');
    const covered = () => page.evaluate(() => document.documentElement.style.getPropertyValue('--covered'));
    const add = page.locator('.nav .add');

    await add.click();
    assert.ok(await typing(), 'the keyboard does not come by itself');
    await standsOn(height - keys - gap);
    assert.ok((await app.sheet.boundingBox()).y >= 40, 'the sheet goes under the clock');
    for (const tile of await app.sheet.locator('.tile').all()) {
      await tile.scrollIntoViewIfNeeded();
      const box = await tile.boundingBox();
      assert.ok(box.y + box.height <= height - keys, 'a picture stays behind the keyboard');
    }
    // The phone may move the page up by itself. The sheet stays between the clock and the keyboard.
    for (const moved of [keys, 120, 0]) {
      await page.evaluate((by) => { visualViewport.offsetTop = by; visualViewport.dispatchEvent(new Event('scroll')); }, moved);
      await standsOn(height - keys - gap + moved);
      assert.ok((await app.sheet.boundingBox()).y - moved >= 40, 'the top of the sheet goes out of sight');
    }
    await app.pick('پول آمد');
    await app.type('2');
    await app.pick('یعنی ۲ هزار؟');
    await app.sheet.getByText('دو هزار تومان').waitFor();
    assert.ok(await typing(), 'the keyboard goes away while the amount is being typed');
    await app.sheet.getByRole('button', { name: /^زمان/ }).click(); // needs no keyboard
    await standsOn(height - gap);
    await page.keyboard.press('Escape');

    // From the second time on there is room before the keyboard is up. When none comes, the sheet goes down again.
    await page.reload();
    await app.unlock();
    await page.locator('.purse').waitFor();
    await page.evaluate(() => { visualViewport.comes = false; });
    await add.click();
    assert.equal(await covered(), `${keys}px`);
    await standsOn(height - gap);
    assert.equal(await covered(), '0px');

    // On the laptop: an edit in the middle, and on with the Enter key.
    const laptop = await open({ width: 1366, height: 768 });
    await laptop.start();
    await laptop.page.locator('.nav .add').click();
    await laptop.type('1234');
    const field = laptop.sheet.getByLabel('مبلغ، به تومان');
    for (const [key, text] of [['ArrowLeft', '۱٬۲۳۴'], ['ArrowLeft', '۱٬۲۳۴'], ['9', '۱۲٬۹۳۴'], ['8', '۱۲۹٬۸۳۴'], ['Backspace', '۱۲٬۹۳۴'], ['Backspace', '۱٬۲۳۴'], ['Backspace', '۱۳۴'], ['7', '۱٬۷۳۴'], ['End', '۱٬۷۳۴'], ['0', '۱۷٬۳۴۰']]) {
      await laptop.page.keyboard.press(key);
      assert.equal(await field.inputValue(), text, `after ${key}`);
    }
    const [seen, typed] = await laptop.sheet.evaluate((d) => {
      const digits = d.querySelector('.digits');
      const pen = document.createElement('canvas').getContext('2d');
      pen.font = getComputedStyle(d.querySelector('.amount input')).font;
      return [digits.getBoundingClientRect().width, pen.measureText(d.querySelector('.amount input').value).width];
    });
    assert.ok(Math.abs(seen - typed) < 1.5, `the caret is ${Math.abs(seen - typed)}px away from the digits that are seen`);
    await laptop.page.keyboard.press('Enter');
    await laptop.page.keyboard.press('Enter');
    await laptop.toast('خوراکِ خانه ثبت شد');
    assert.equal(await laptop.pocket(), 20_482_660);
  },

  /** For when someone else can see the screen. */
  async veil({ open }) {
    const app = await open();
    const { page } = app;
    await app.start({ 'سامان': '20000000' }, '500000');
    await app.add(3_300_000, 'هدیه', 'پول آمد');
    await page.locator('.face-tap').click();
    await page.locator('.jib[data-mood="shut"]').waitFor();
    const seen = async () => latin(await page.locator('.home-a').innerText());
    const secrets = [/23800000/, /20[.٫]5/, /3[.٫]3/];
    for (const s of secrets) assert.doesNotMatch(await seen(), s);
    assert.doesNotMatch(latin(await page.locator('.have').getAttribute('aria-label')), /\d/);
    await app.go('accounts');
    await page.locator('.wallet').waitFor();
    assert.doesNotMatch(latin(await page.locator('.wallet').innerText()), /\d{3}/);
    await page.reload();
    await app.unlock();
    await page.locator('.wallet').waitFor();
    assert.doesNotMatch(latin(await page.locator('.wallet').innerText()), /\d{3}/, 'forgotten after opening again');
    await app.go('home');
    await page.locator('.face-tap').click();
    assert.equal(await app.pocket(), 23_800_000);
  },

  /** Every small scene ends by itself, on the right number, and the page is quiet afterwards. */
  async motion({ open }) {
    await Promise.all(['no-preference', 'reduce'].map(async (reducedMotion) => {
      const app = await open({ reducedMotion });
      const { page } = app;
      await app.start();
      const fly = page.locator('.fly');
      const shown = async () => number(await page.locator('.have .num').innerText());
      for (const [amount, what, kind, way, left] of [[400_000, 'رفت‌وآمد', undefined, 'out', 20_100_000], [900_000, 'هدیه', 'پول آمد', 'in', 21_000_000]]) {
        await app.add(amount, what, kind);
        if (reducedMotion === 'no-preference') await page.locator(`.fly.${way}`).waitFor({ state: 'attached' });
        await fly.waitFor({ state: 'detached', timeout: 4_000 });
        const again = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').map((a) => a.animationName).filter((n) => ['land', 'sew', 'peek', 'wake'].includes(n)));
        assert.deepEqual(again, [], 'the pocket greets again after each item');
        await page.waitForTimeout(100);
        assert.equal(await shown(), left);
      }
      await page.locator('.nav .add').click();
      await app.sheet.locator('.tile').first().click(); // no amount yet: it nods and stays open
      await app.sheet.locator('.tile[data-play]').first().waitFor({ state: 'detached', timeout: 3_000 }).catch(() => assert.fail('a tile never comes to rest'));
      await page.keyboard.press('Escape');
      await page.locator('dialog').waitFor({ state: 'detached' });
      await page.locator('.toast').waitFor({ state: 'detached', timeout: 9_000 });
      await page.waitForTimeout(400);
      const busy = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').map((a) => `${a.animationName ?? a.transitionProperty} on ${a.effect.target.className.baseVal ?? a.effect.target.className}`).filter((n) => !/on (pupil|ball)/.test(n)));
      assert.deepEqual(busy, [], 'something keeps moving with nobody touching it');
    }));
  },

  async accounts({ open }) {
    const app = await open();
    const { page } = app;
    await app.start({ 'سامان': '20000000' }, '0');
    await app.go('accounts');
    await page.locator('.card', { hasText: 'سامان' }).click();
    await page.getByLabel('الان واقعاً چقدر در این حساب است؟، به تومان').fill('19600000');
    await app.sheet.getByText('۴۰۰٬۰۰۰ تومان کمتر').waitFor();
    await app.pick('ذخیره');
    await app.toast('یک خرجِ بی‌نام نوشتم');
    await app.go('home');
    assert.equal(await app.pocket(), 19_600_000);
    await page.getByText('۱ مورد هنوز اسم ندارد').waitFor();

    // A wrong first number is corrected without inventing an expense.
    await app.go('accounts');
    await page.locator('.card', { hasText: 'سامان' }).click();
    await page.getByLabel('الان واقعاً چقدر در این حساب است؟، به تومان').fill('30000000');
    await app.sheet.getByText('عددِ روزِ اول را اشتباه نوشته بودم').click();
    await app.pick('ذخیره');
    await app.toast('تغییر ذخیره شد');
    await app.go('home');
    assert.equal(await app.pocket(), 30_000_000);
    await page.getByText('۱ مورد هنوز اسم ندارد').waitFor();

    // Something from before the start shows in spending and leaves the balance alone.
    await page.locator('.nav .add').click();
    await app.type('250000');
    await app.sheet.getByRole('button', { name: /^زمان/ }).click();
    await app.sheet.locator('.date', { hasText: /^۳$/ }).click();
    await app.sheet.getByText('پیش از شروعِ برنامه است').waitFor();
    await app.pick('سلامت');
    await app.sheet.waitFor({ state: 'detached' });
    assert.equal(await app.pocket(), 30_000_000);
    assert.match(await app.patch('سلامت'), /۲۵۰ هزار/);

    // The first day itself: bought before the balance was typed in. That is asked only where the time is chosen.
    await page.locator('.nav .add').click();
    assert.equal(await app.sheet.getByText('قبل از شروع').count(), 0);
    await app.type('90000');
    await app.sheet.getByRole('button', { name: /^زمان/ }).click();
    await app.sheet.getByText('قبل از شروعِ برنامه بوده').click();
    await app.sheet.getByRole('button', { name: 'زمان: امروز، قبل از شروع' }).waitFor();
    await app.pick('سلامت');
    await app.sheet.waitFor({ state: 'detached' });
    assert.equal(await app.pocket(), 30_000_000);
    assert.match(await app.patch('سلامت'), /۳۴۰ هزار/);
  },

  async backup({ open }) {
    const phone = await open();
    await phone.start();
    await phone.add(185_000, 'شام و کافه');
    const code = async (app) => {
      await app.go('settings');
      await app.page.waitForFunction(() => /^[۰-۹]{6}$/.test(document.querySelector('.code')?.textContent ?? ''));
      await app.page.waitForTimeout(150);
      return app.text('.code');
    };
    const save = async (app) => {
      await app.go('settings');
      const [download] = await Promise.all([app.page.waitForEvent('download'), app.tap('بساز', true)]);
      assert.match(download.suggestedFilename(), /^jib-1405-10-07\.json$/);
      return download.path();
    };
    const bring = async (app, name, file) => {
      const [chooser] = await Promise.all([app.page.waitForEvent('filechooser'), app.tap(name, true)]);
      await chooser.setFiles(file);
    };

    const first = await save(phone);
    const text = readFileSync(first, 'utf8');
    for (const secret of ['185000', 'سامان', 'شام', PASS]) assert.ok(!text.includes(secret), `the file shows ${secret}`);

    const laptop = await open({ width: 1366, height: 768 });
    await bring(laptop, 'از دستگاهِ دیگرم فایل دارم', first);
    await laptop.page.getByLabel('رمز', { exact: true }).fill('not-the-pass');
    await laptop.tap('باز کن', true);
    await laptop.page.getByRole('alert').filter({ hasText: 'رمز درست نیست' }).waitFor();
    await laptop.page.getByLabel('رمز', { exact: true }).fill(PASS);
    await laptop.tap('باز کن', true);
    await laptop.leaveFace();
    assert.equal(await laptop.pocket(), await phone.go('home').then(() => phone.pocket()));
    assert.equal(await code(laptop), await code(phone));

    // Both go on separately, then exchange files and are the same again.
    await phone.add(60_000, 'رفت‌وآمد');
    await laptop.add(900_000, 'لباس');
    assert.notEqual(await code(laptop), await code(phone));
    await bring(laptop, 'باز کن', await save(phone));
    await laptop.toast('۱ چیزِ تازه آمد');
    await bring(phone, 'باز کن', await save(laptop));
    await phone.toast('۱ چیزِ تازه آمد');
    assert.equal(await code(laptop), await code(phone));
    await phone.go('home');
    await phone.page.locator('.purse').waitFor();
    assert.equal(await phone.pocket(), 20_500_000 - 185_000 - 60_000 - 900_000);

    const wrong = join(tmpdir(), 'jib-e2e-other.json');
    writeFileSync(wrong, '{"hello":1}');
    await phone.go('settings');
    await bring(phone, 'باز کن', wrong);
    await phone.toast('مالِ این برنامه نیست');
    rmSync(wrong);
  },

  async lock({ open }) {
    const app = await open();
    const { page } = app;
    await app.start();
    await app.add(777_000, 'هدیه');

    // What is on the disk says nothing.
    const disk = await page.evaluate(() => new Promise((resolve, reject) => {
      const request = indexedDB.open('jib');
      request.onerror = reject;
      request.onsuccess = () => {
        const t = request.result.transaction(['rows', 'local']);
        const rows = t.objectStore('rows').getAll();
        const local = t.objectStore('local').getAll();
        t.oncomplete = () => { request.result.close(); resolve(rows.result.map((b) => new TextDecoder().decode(b)).join('') + JSON.stringify(local.result)); };
      };
    }));
    for (const secret of ['7770000', 'سامان', 'هدیه', PASS]) assert.ok(!disk.includes(secret), `the disk shows ${secret}`);

    await page.reload();
    await app.unlock('wrong-one');
    await page.getByRole('alert').filter({ hasText: 'رمز درست نیست' }).waitFor();
    await app.unlock();
    await page.locator('.purse').waitFor();
    assert.equal(await app.pocket(), 19_723_000);

    // Nobody there for five minutes, with a sheet open: it locks and the sheet is gone.
    await page.locator('.nav .add').click();
    await page.clock.runFor(5 * 60_000 + 21_000);
    await page.getByLabel('رمز', { exact: true }).waitFor();
    assert.equal(await page.locator('.purse').count(), 0);
    await app.unlock();
    await page.locator('.purse').waitFor();
    assert.equal(await page.locator('dialog[open]').count(), 0);

    // New passcode: the old one is refused.
    await app.go('settings');
    await app.tap('عوض کن', true);
    await page.getByLabel('رمزِ فعلی').fill(PASS);
    await page.getByLabel('رمزِ تازه', { exact: true }).fill('۱۲۳۴۵۶');
    await page.getByLabel('تکرارِ رمزِ تازه').fill('123456');
    await app.sheet.getByRole('button', { name: 'عوض کن', exact: true }).click();
    await app.toast('رمز عوض شد');
    await app.tap('الان قفل کن');
    await app.unlock();
    await page.getByRole('alert').waitFor();
    await app.unlock('123456');
    await page.locator('.page-head').waitFor();

    // Wiping needs the words typed, and leaves a fresh start.
    await app.tap('پاک کن', true);
    const last = app.button('همه را پاک کن');
    assert.ok(await last.isDisabled());
    await page.getByLabel('برای مطمئن شدن بنویس').fill('پاک کن');
    await last.click();
    await app.button('شروع کن').waitFor();
    await page.reload();
    await app.button('شروع کن').waitFor();
  },

  async face({ open }) {
    const app = await open({ prepare: async (page) => {
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('WebAuthn.enable');
      const add = () => cdp.send('WebAuthn.addVirtualAuthenticator', { options: {
        protocol: 'ctap2', ctap2Version: 'ctap2_1', transport: 'internal', hasResidentKey: true, hasUserVerification: true, hasPrf: true,
        isUserVerified: true, automaticPresenceSimulation: true,
      } });
      let { authenticatorId } = await add();
      page.faceSays = (yes) => cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: yes });
      // Like the real ones, it stays blocked after a few refusals; this puts a fresh one in its place.
      page.newFace = async () => {
        await cdp.send('WebAuthn.removeVirtualAuthenticator', { authenticatorId });
        ({ authenticatorId } = await add());
      };
    } });
    const { page } = app;
    await app.tap('شروع کن');
    await page.getByLabel('رمز', { exact: true }).fill(PASS);
    await page.getByLabel('تکرارِ رمز').fill(PASS);
    await app.tap('بعدی');
    await page.getByLabel('پولِ نقد، به تومان').fill('700000');
    await app.tap('تمام', true);
    await app.tap('بله، فعال کن');
    await page.locator('.purse').waitFor();

    // Opens by itself when the face is right, and falls back to the passcode when it is not.
    await page.reload();
    await page.locator('.purse').waitFor();
    assert.equal(await app.pocket(), 700_000);
    await page.faceSays(false);
    await page.reload();
    await page.getByLabel('رمز', { exact: true }).waitFor();
    await page.waitForTimeout(400);
    assert.equal(await page.locator('.purse').count(), 0);
    await app.unlock();
    await page.locator('.purse').waitFor();

    await app.go('settings');
    await app.tap('خاموش کن');
    await page.newFace();
    await page.reload();
    await page.getByLabel('رمز', { exact: true }).waitFor();
    assert.equal(await app.button(/^با /).count(), 0);
    await app.unlock();
    await app.button('روشن کن').click();
    await page.getByLabel('اول رمزِ برنامه را بزن').fill('wrong-one');
    await app.tap('ادامه');
    await page.getByRole('alert').waitFor();
    await page.getByLabel('اول رمزِ برنامه را بزن').fill(PASS);
    await app.tap('ادامه');
    await app.tap('فعال کن', true);
    await app.toast('باز می‌شود');
    await page.reload();
    await page.locator('.page-head').waitFor();
  },

  async offline({ open, own }) {
    const site = await own();
    const app = await open({ url: site.url });
    const { page } = app;
    await app.start();
    await page.evaluate(() => navigator.serviceWorker.ready.then((r) => new Promise((done) => {
      if (navigator.serviceWorker.controller) done();
      else navigator.serviceWorker.addEventListener('controllerchange', () => done());
    })));
    await site.stop();
    await page.reload();
    await app.unlock();
    await page.locator('.purse').waitFor();
    await app.add(100_000, 'سلامت');
    await page.reload();
    await app.unlock();
    await page.locator('.purse').waitFor();
    assert.equal(await app.pocket(), 20_400_000);
    assert.ok(await page.evaluate(() => document.fonts.check('16px Vazirmatn', 'جیب')), 'the font is not on the device');
    assert.equal(await page.locator('.brand img').evaluate((i) => i.naturalWidth > 0), true, 'the picture is not on the device');
  },

  async update({ open, own }) {
    const next = mkdtempSync(join(tmpdir(), 'jib-e2e-'));
    cpSync('dist', next, { recursive: true });
    writeFileSync(join(next, 'sw.js'), readFileSync('dist/sw.js', 'utf8').replace(/const VERSION = '[^']+'/, "const VERSION = 'next'"));
    writeFileSync(join(next, 'index.html'), readFileSync('dist/index.html', 'utf8').replace('<title>جیب</title>', '<title>جیبِ تازه</title>'));
    const site = await own();
    const app = await open({ url: site.url });
    const { page } = app;
    await app.start();
    await page.evaluate(() => navigator.serviceWorker.ready);
    site.root = next;
    await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r.update()));
    await page.getByText('نسخه‌ی تازه آماده است.').waitFor();
    assert.equal(await page.title(), 'جیب', 'changed under the hands of the user');
    await app.tap('به‌روز کن');
    await page.getByLabel('رمز', { exact: true }).waitFor();
    assert.equal(await page.title(), 'جیبِ تازه');
    await app.unlock();
    await page.locator('.purse').waitFor();
    assert.equal(await app.pocket(), 20_500_000);
    assert.deepEqual(await page.evaluate(() => caches.keys()), ['jib-next']);
    rmSync(next, { recursive: true });
  },

  async twotabs({ open }) {
    const app = await open();
    await app.start();
    const second = await app.another();
    await second.unlock();
    await second.page.locator('.purse').waitFor();
    await app.add(300_000, 'باشگاه');
    await second.pocketSays('۲۰٬۲۰۰');
  },

  async install({ open, site }) {
    const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Mobile/15E148 Safari/604.1';
    const app = await open({ userAgent: iphone });
    await app.page.getByText('Add to Home Screen').waitFor();
    assert.equal(await app.button('شروع کن').count(), 0, 'data could be typed into Safari and be lost there');
    await app.tap('اول یک نمونه ببینم');
    await app.page.locator('.purse').waitFor();
    const manifest = await (await fetch(`${site.url}manifest.webmanifest`)).json();
    assert.equal(manifest.display, 'standalone');
    for (const { src } of manifest.icons) assert.equal((await fetch(site.url + src)).status, 200);
    const shortcut = await open({ hash: '#/home?add' });
    await shortcut.start();
    await shortcut.sheet.getByText('چی شد؟').waitFor();
  },

  /** Every page at every size: nothing sticks out, text is readable, targets are big enough for a finger. */
  async looks({ open }) {
    const pages = ['home', 'spending', 'spending?k=in', 'budget', 'accounts', 'settings'];
    await Promise.all([[360, 740], [390, 844], [768, 1024], [900, 700], [1440, 900]].map(async ([width, height]) => {
      const app = await open({ width, height });
      const { page } = app;
      await app.tap('اول یک نمونه ببینم');
      await page.locator('.purse').waitFor();
      // Measured at rest: on its way in, a sheet is smaller than it is.
      const settled = () => page.evaluate(() => Promise.all(document.querySelector('dialog[open]').getAnimations({ subtree: true }).filter((a) => a.effect.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))).then(() => {}));
      const check = async (where) => {
        const found = await page.evaluate(audit);
        assert.deepEqual(found, [], `${where} at ${width}`);
      };
      for (const p of pages) {
        await app.go(p);
        await page.waitForTimeout(80);
        await check(p);
      }
      await app.go('home');
      await page.locator('.nav .add').click();
      await settled();
      await check('entry');
      await app.pick('پول آمد');
      await check('entry, income');
      await app.sheet.getByRole('button', { name: /^زمان/ }).click();
      await check('entry, day');
      await page.keyboard.press('Escape');
      await app.tap('اسم بگذار');
      await settled();
      await check('naming');
    }));
  },
};

/** Runs inside the page. */
function audit() {
  const found = [];
  const root = document.documentElement;
  if (root.scrollWidth > root.clientWidth) found.push(`scrolls sideways by ${root.scrollWidth - root.clientWidth}px`);
  const scope = document.querySelector('dialog[open]') ?? document.body;
  const pen = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  const known = new Map();
  const parse = (c) => {
    if (!known.has(c)) {
      pen.clearRect(0, 0, 1, 1);
      pen.fillStyle = c;
      pen.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = pen.getImageData(0, 0, 1, 1).data;
      known.set(c, { r, g, b, a: a / 255 });
    }
    return known.get(c);
  };
  const light = ({ r, g, b }) => {
    const [x, y, z] = [r, g, b].map((v) => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return 0.2126 * x + 0.7152 * y + 0.0722 * z;
  };
  const under = (el) => {
    if (el.closest('.belly, .wallet-front')) return { r: 47, g: 102, b: 174 };
    const layers = [];
    for (let e = el; e; e = e.parentElement) {
      // On a patterned patch the darker threads count.
      const c = parse(e.matches('.piece') ? `color-mix(in oklab, ${getComputedStyle(e).getPropertyValue('--c')} 31%, #fff)` : getComputedStyle(e).backgroundColor);
      layers.push(c);
      // The drop of glass under the current tab, where it is clearest.
      if (e.matches('.nav a[aria-current]')) layers.push({ r: 255, g: 255, b: 255, a: 0.5 });
      if (c.a === 1) break;
      // Glass lies over whatever is below it; the pocket is the darkest thing there.
      if (e.matches('.nav, dialog, .toast')) { layers.push({ r: 47, g: 102, b: 174, a: 1 }); break; }
    }
    const mix = (top, below) => Object.fromEntries(['r', 'g', 'b'].map((k) => [k, top[k] * top.a + below[k] * (1 - top.a)]));
    return layers.reduceRight((below, top) => mix(top, below), parse(getComputedStyle(root).backgroundColor));
  };
  const visible = (el) => {
    const b = el.getBoundingClientRect();
    return b.width > 1 && b.height > 1 && getComputedStyle(el).visibility === 'visible';
  };
  for (const el of scope.querySelectorAll('*')) {
    if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) || !visible(el) || el.closest(':disabled, .away')) continue;
    const [a, b] = [light(parse(getComputedStyle(el).color)), light(under(el))].sort((x, y) => y - x);
    const ratio = (a + 0.05) / (b + 0.05);
    const style = getComputedStyle(el);
    const size = parseFloat(style.fontSize);
    const large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
    if (ratio < (large ? 3 : 4.5)) found.push(`contrast ${ratio.toFixed(2)}: ${el.textContent.trim().slice(0, 30)}`);
    if (size < 11.5) found.push(`tiny text ${size}px: ${el.textContent.trim().slice(0, 30)}`);
    if (el.scrollWidth > el.clientWidth + 1 && style.overflow === 'hidden' && style.textOverflow !== 'ellipsis') found.push(`cut: ${el.textContent.trim().slice(0, 30)}`);
  }
  for (const el of scope.querySelectorAll('button, a[href], input, select, summary')) {
    if (!visible(el) || el.closest('.away')) continue;
    const box = (el.closest('label') ?? el).getBoundingClientRect();
    // On the patchwork a small share is a small patch; the same page is one tap away in the budget.
    if ((box.height < 39.5 || box.width < 39.5) && !el.matches('.piece')) found.push(`small target ${Math.round(box.width)}x${Math.round(box.height)}: ${(el.getAttribute('aria-label') ?? el.textContent).trim().slice(0, 30)}`);
    if (!(el.getAttribute('aria-label') ?? el.closest('label')?.textContent ?? el.textContent).trim()) found.push(`no name: ${el.outerHTML.slice(0, 80)}`);
  }
  return [...new Set(found)];
}

const wanted = process.argv.slice(2);
const names = Object.keys(scenarios).filter((n) => !wanted.length || wanted.includes(n));
const site = await serve('dist');
const browser = await chromium.launch({ channel: 'msedge' });
const sites = [site];
let failed = 0;

async function play(name) {
  const contexts = [];
  const strange = [];
  const open = async ({ width = 390, height = 844, url = site.url, hash = '', prepare, userAgent, reducedMotion = 'no-preference' } = {}) => {
    const phone = width < 700;
    const context = await browser.newContext({ viewport: { width, height }, isMobile: phone, hasTouch: phone, locale: 'fa-IR', timezoneId: 'Asia/Tehran', userAgent, reducedMotion });
    contexts.push(context);
    const origin = new URL(url).origin;
    const fresh = async () => {
      const page = await context.newPage();
      page.setDefaultTimeout(12_000);
      await page.clock.install({ time: START });
      page.on('pageerror', (e) => strange.push(`error in the page: ${e.message}`));
      page.on('console', (m) => ['error', 'warning'].includes(m.type()) && strange.push(`console: ${m.text()}`));
      page.on('request', (r) => { if (!r.url().startsWith(origin) && !/^(blob|data):/.test(r.url())) strange.push(`asked another address: ${r.url()}`); });
      await prepare?.(page);
      await page.goto(url + hash);
      await page.locator('#root > *').first().waitFor();
      const app = new App(page);
      app.another = fresh;
      return app;
    };
    return fresh();
  };
  const own = async () => { const s = await serve('dist'); sites.push(s); return s; };
  const begun = Date.now();
  try {
    await scenarios[name]({ open, own, site });
    assert.deepEqual(strange, []);
    console.log(`ok    ${name} (${((Date.now() - begun) / 1000).toFixed(1)}s)`);
  } catch (e) {
    failed++;
    console.log(`FAIL  ${name}: ${e.message.split('\n').slice(0, 14).join('\n      ')}${strange.length ? `\n      ${strange.join('\n      ')}` : ''}`);
    const page = contexts.at(-1)?.pages().at(-1);
    if (process.env.SHOTS && page) await page.screenshot({ path: join(process.env.SHOTS, `fail-${name}.png`) }).catch(() => {});
  }
  await Promise.all(contexts.map((c) => c.close()));
}

// A few at a time: each start does real, slow key work.
const queue = [...names];
await Promise.all(Array.from({ length: 4 }, async () => { while (queue.length) await play(queue.shift()); }));
await browser.close();
await Promise.all(sites.map((s) => s.stop().catch(() => {})));
console.log(failed ? `${failed} of ${names.length} failed` : `all ${names.length} passed`);
process.exitCode = failed ? 1 : 0;
