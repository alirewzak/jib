// Uses the built app (`npm run build` first) in Edge, the way a person would.
// node e2e/run.mjs            every scenario
// node e2e/run.mjs backup     only the ones named
// WIDTHS=360,390 node e2e/run.mjs looks     only these sizes
// ENGINE=webkit node e2e/run.mjs start      in the engine of an iPhone, once `npx playwright-core install webkit` was run
// DIST=folder node e2e/run.mjs start        another build than the one in dist
// All names and numbers here are made up.
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { chromium, webkit } from 'playwright-core';

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const SAFARI = process.env.ENGINE === 'webkit';
const DIST = process.env.DIST ?? 'dist';
const WIDTHS = (process.env.WIDTHS ?? '').split(',').filter(Boolean).map(Number);
const PASS = 'made-up-pass';
const START = '2026-12-28T10:00:00+03:30'; // Monday, 7 Dey 1405
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Mobile/15E148 Safari/604.1';

/**
 * A picture as large as the screen of a phone. Not a screenshot: in the engine of Safari the tool adds a style of its own to
 * the page for that, which the page rightly refuses.
 */
const pictureFrom = async (page) => ({ name: 'IMG_0001.PNG', mimeType: 'image/png', buffer: Buffer.from(await page.evaluate(async () => {
  const canvas = Object.assign(document.createElement('canvas'), { width: 1179, height: 2556 });
  const pen = canvas.getContext('2d');
  for (let y = 0; y < 2556; y += 36) {
    pen.fillStyle = `hsl(${y / 8} 70% 80%)`;
    pen.fillRect(0, y, 1179, 36);
  }
  const blob = await new Promise((done) => canvas.toBlob(done));
  return [...new Uint8Array(await blob.arrayBuffer())];
})) });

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

/**
 * Nobody reads what has just appeared under their finger and answers it in less time than this. The app takes that for one tap,
 * so a click close to the last one waits a little.
 */
function likeAFinger(page) {
  const locator = Object.getPrototypeOf(page.locator('html'));
  if (locator.click.slow) return;
  const { click } = locator;
  const last = new WeakMap();
  locator.click = async function (options) {
    // Where it comes to rest. Not with a trial of the click: the page would take that for a tap.
    await this.scrollIntoViewIfNeeded();
    let box = await this.boundingBox();
    for (let before = null; box?.y !== before?.y || box?.x !== before?.x;) {
      before = box;
      await this.page().waitForTimeout(40);
      box = await this.boundingBox();
    }
    if (!box) return click.call(this, options);
    const [x, y, was] = [box.x + box.width / 2, box.y + box.height / 2, last.get(this.page())];
    if (was && Math.hypot(x - was.x, y - was.y) < 40) await this.page().waitForTimeout(Math.max(0, 380 - (Date.now() - was.at)));
    await click.call(this, options);
    last.set(this.page(), { x, y, at: Date.now() });
  };
  locator.click.slow = true;
}

class App {
  constructor(page) { this.page = page; likeAFinger(page); }
  button(name, exact = false) { return this.page.getByRole('button', { name, exact }); }
  async tap(name, exact = false) { await this.button(name, exact).first().click(); }
  get sheet() { return this.page.locator('dialog[open]:not([data-leaving])'); }
  async pick(name) { await this.sheet.getByRole('button', { name, exact: true }).click(); }
  /** The number on the pocket runs to its value; what is read out is exact from the start. */
  async pocket() { return number(await this.page.locator('.have').getAttribute('aria-label')); }
  async pocketSays(part) { await this.page.locator(`.have[aria-label*="${part}"]`).waitFor(); }
  /** Nobody gets from one button to the next in less time than this. */
  async go(hash) {
    await this.page.waitForTimeout(60);
    await this.page.evaluate((h) => { location.hash = `/${h}`; }, hash);
  }
  async toast(part) { await this.page.locator('.toast', { hasText: part }).waitFor(); }
  async text(selector) { return (await this.page.locator(selector).first().innerText()).replace(/\s+/g, ' '); }
  /** What the page says about one category under "where it went". */
  async spentOn(name) {
    const others = this.page.locator('.others[aria-expanded=false]');
    if (await others.count()) await others.click();
    return this.text(`.share:has-text("${name}")`);
  }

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
    assert.match(await app.spentOn('لباس'), /۲۵۰ هزار/);

    // Unnamed items wait until they are asked about.
    await app.add(120_000, 'بعداً می‌گویم');
    await page.getByText('۱ مورد هنوز اسم ندارد').click();
    await app.sheet.getByText('برای چی بود؟').waitFor();
    assert.equal(await app.sheet.locator('.again').count(), 0, 'a guess out of nothing');
    await app.pick('دوستان');
    await app.toast('همه‌ی خرج‌ها اسم دارند');
    assert.equal(await page.getByText('هنوز اسم ندارد').count(), 0);

    // The same odd amount once more: the app has a guess, and one tap is the answer.
    const friends = number(await app.spentOn('دوستان'));
    await app.add(120_000, 'بعداً می‌گویم');
    await page.getByText('۱ مورد هنوز اسم ندارد').click();
    await app.sheet.getByRole('button', { name: /^دوستان.*مثلِ دفعه‌ی قبل/ }).click();
    await app.sheet.waitFor({ state: 'detached' });
    assert.equal(number(await app.spentOn('دوستان')), friends + 120);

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

  /** Several people share costs: who gets how much, how they become even, and what of it is in the user's own books. */
  async split({ open }) {
    const keep = (page) => page.addInitScript(() => {
      navigator.canShare = () => true;
      navigator.share = async ({ text }) => { window.given = text; };
      navigator.clipboard.writeText = async (text) => { window.given = text; };
    });
    const app = await open({ prepare: keep });
    const { page } = app;
    await app.start();
    const stands = async (name) => (await page.locator('.pane li', { hasText: name }).innerText()).replace(/\s+/g, ' ');
    const pays = async () => (await page.locator('.settle li .row-main').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
    const who = (question) => app.sheet.getByRole('group', { name: question });

    // A group is a name with one tap, and people typed in one go.
    await app.go('accounts');
    await page.getByText('آخرش کی به کی چقدر بدهد').waitFor();
    await app.tap('جمعِ تازه');
    await app.pick('بساز');
    await app.sheet.getByText('اسمِ دستِ‌کم یک نفرِ دیگر را بنویس.').waitFor();
    await app.pick('سفر');
    await app.sheet.getByLabel('اسمِ نفرِ بعد').fill('سارا، رضا، مینا');
    assert.equal(await app.sheet.locator('.names input').count(), 4, 'three people and an empty row');
    await app.pick('بساز');
    await page.locator('h1', { hasText: 'سفر' }).waitFor();
    assert.deepEqual(await page.locator('.crew li > span:last-child').allInnerTexts(), ['تو', 'سارا', 'رضا', 'مینا']);

    // The button in the middle adds to this group: the amount and one tap, when the user paid for all.
    await page.locator('.nav .add').click();
    await app.pick('ثبت');
    await app.sheet.getByText('اول مبلغ را بزن').waitFor();
    await app.type('1000000');
    await app.sheet.getByText('نفری ۲۵۰٬۰۰۰ تومان').waitFor();
    await app.sheet.getByLabel('چی بود؟').fill('ویلا');
    await app.pick('ثبت');
    await app.toast('سهمِ تو ۲۵۰ هزار تومان');
    await page.locator('.glow-sum:has-text("باید به تو برگردد") [aria-label="۷۵۰ هزار تومان"]').waitFor();

    // Somebody else paid, and it was not the same for everyone: empty places share the rest.
    await page.locator('.nav .add').click();
    await app.type('600000');
    await who('کی داد؟').getByRole('button', { name: 'رضا' }).click();
    assert.equal(await app.sheet.getByRole('button', { name: /^از حسابِ/ }).count(), 0, 'asks for an account although somebody else paid');
    await app.pick('سهم‌ها فرق دارد');
    await app.sheet.getByLabel('تو، به تومان').fill('100000');
    await app.sheet.getByLabel('سارا، به تومان').fill('700000');
    await app.sheet.getByText('۲۰۰٬۰۰۰ تومان بیشتر از کلِ خرج شد.').waitFor();
    await app.pick('ثبت');
    await app.sheet.waitFor();
    await app.sheet.getByLabel('سارا، به تومان').fill('200000');
    assert.equal(await app.sheet.getByLabel('مینا، به تومان').getAttribute('placeholder'), '۱۵۰٬۰۰۰');
    await app.pick('ثبت');
    await app.sheet.waitFor({ state: 'detached' });
    assert.match(await stands('تو'), /۶۵۰ هزار طلب/);
    assert.match(await stands('سارا'), /۴۵۰ هزار بدهی/);
    assert.match(await stands('رضا'), /۶۰۰ هزار خرج کرد ۲۰۰ هزار طلب/);
    assert.match(await stands('مینا'), /۴۰۰ هزار بدهی/);
    assert.deepEqual(await pays(), ['۴۵۰٬۰۰۰ سارا به تو بدهد', '۲۰۰٬۰۰۰ مینا به تو بدهد', '۲۰۰٬۰۰۰ مینا به رضا بدهد']);

    // In the books of the user only the own part is spent, and the sum on the first page says where the rest is.
    await app.go('home');
    assert.equal(await app.pocket(), 19_500_000);
    assert.match(await app.text('.sum'), /خرج شد ۳۵۰ هزار/);
    assert.match(await app.text('.sum'), /۶۵۰ هزار هم برای بقیه دادی/);
    assert.match(await app.spentOn('دوستان'), /۳۵۰ هزار/);
    assert.match(await app.text('.row:has-text("ویلا")'), /سفر، ۱٬۰۰۰٬۰۰۰ دادی.*۲۵۰٬۰۰۰/);

    // The text for the others has the same numbers.
    await page.locator('.row', { hasText: '۴ نفر' }).click();
    await app.tap('فرستادنِ حساب برای بقیه');
    assert.match(await page.evaluate(() => window.given), /روی هم ۱٬۶۰۰٬۰۰۰ تومان خرج شد[\s\S]*سارا چیزی نداد؛ سهمش ۴۵۰٬۰۰۰ بود[\s\S]*سارا ۴۵۰٬۰۰۰ تومان به من بدهد/);

    // Settling: between others one tap, and that can be taken back. Money for the user asks which account.
    await page.locator('.settle li', { hasText: 'مینا به رضا' }).getByRole('button').click();
    await app.toast('مینا ۲۰۰ هزار تومان به رضا داد');
    assert.equal((await pays()).length, 2);
    await app.tap('برگردان');
    await page.locator('.settle li').nth(2).waitFor();
    await page.locator('.settle li', { hasText: 'سارا به تو' }).getByRole('button').click();
    await app.sheet.getByText('چهارصد و پنجاه هزار تومان').waitFor();
    await app.pick('ثبت');
    await app.toast('سارا ۴۵۰ هزار تومان به تو داد');
    assert.match(await stands('سارا'), /صاف/);
    await app.tap('برگشت');
    await page.locator('.purse').waitFor();
    assert.equal(await app.pocket(), 19_950_000);
    assert.match(await app.text('.sum'), /۲۰۰ هزار هم برای بقیه دادی/);
    assert.equal(await page.locator('.sum .came b').innerText(), '۰', 'money given back counts as earned');
  },

  /** A shared cost that begins in the books of the user, and what can be changed about it later. */
  async shared({ open }) {
    const app = await open();
    const { page } = app;
    await app.start();
    const stands = async (name) => (await page.locator('.pane li', { hasText: name }).innerText()).replace(/\s+/g, ' ');
    const who = (question) => app.sheet.getByRole('group', { name: question });

    // Nobody to share with yet: they are asked for first, and then it goes on with the same item.
    await app.add(300_000, 'بعداً می‌گویم');
    await app.tap('اسم بگذار');
    await app.pick('دُنگی');
    await app.sheet.getByLabel('اسمِ نفرِ بعد').fill('سارا، رضا، مینا');
    await app.pick('ادامه');
    await app.sheet.getByText('نفری ۷۵٬۰۰۰ تومان').waitFor();
    assert.equal(await who('کی داد؟').count(), 0, 'it is known who paid');
    await app.pick('ثبت');
    await app.toast('همه‌ی خرج‌ها اسم دارند');
    assert.equal(await app.pocket(), 20_200_000);
    assert.match(await app.text('.sum'), /خرج شد ۷۵ هزار/);
    await page.locator('.row', { hasText: 'با سارا و رضا و بقیه' }).first().waitFor();
    await page.locator('.row', { hasText: '۳۰۰٬۰۰۰ دادی' }).click();
    await app.sheet.getByRole('button', { name: /دُنگی نبود/ }).click();
    await app.toast('حالا یک موردِ معمولی است');
    assert.match(await app.text('.sum'), /خرج شد ۳۰۰ هزار/);
    assert.equal(await app.pocket(), 20_200_000);

    // Straight from the entry sheet, with what was typed there.
    await page.locator('.nav .add').click();
    await app.type('80000');
    await app.pick('دُنگی');
    await app.sheet.getByText('نفری ۲۰٬۰۰۰ تومان').waitFor();
    await who('برای کی بود؟').getByRole('button', { name: 'رضا' }).click();
    await who('برای کی بود؟').getByRole('button', { name: 'مینا' }).click();
    await app.sheet.getByText('نفری ۴۰٬۰۰۰ تومان').waitFor();
    await app.pick('ثبت');
    await app.sheet.waitFor({ state: 'detached' });

    // Several paid together, and the total is what was used.
    await page.locator('.row', { hasText: '۴ نفر' }).click();
    await page.locator('.nav .add').click();
    await app.pick('چند نفر دادند');
    await who('کی داد؟').getByRole('button', { name: 'رضا' }).click();
    await app.pick('سهم‌ها فرق دارد');
    for (const [name, amount] of [['تو', '100000'], ['سارا', '200000'], ['رضا', '200000'], ['مینا', '100000']]) await app.sheet.getByRole('group', { name: 'سهمِ هر کس' }).getByLabel(`${name}، به تومان`).fill(amount);
    await app.sheet.getByText('جمعِ سهم‌ها ۶۰۰٬۰۰۰ تومان است').waitFor();
    await app.sheet.getByRole('group', { name: 'هر کس چقدر داد' }).getByLabel('رضا، به تومان').fill('400000');
    assert.equal(await app.sheet.getByRole('group', { name: 'هر کس چقدر داد' }).getByLabel('تو، به تومان').getAttribute('placeholder'), '۲۰۰٬۰۰۰');
    // So much work is not lost with one wrong tap.
    await page.keyboard.press('Escape');
    await app.sheet.waitFor({ state: 'detached' });
    await page.locator('.toast', { hasText: 'ثبت نشد' }).getByRole('button', { name: 'برگردان' }).click();
    assert.equal(await app.sheet.getByRole('group', { name: 'هر کس چقدر داد' }).getByLabel('رضا، به تومان').inputValue(), '۴۰۰٬۰۰۰');
    await app.pick('ثبت');
    await app.sheet.waitFor({ state: 'detached' });
    assert.match(await stands('رضا'), /۴۰۰ هزار خرج کرد ۲۰۰ هزار طلب/);
    assert.match(await stands('تو'), /۲۸۰ هزار خرج کردی ۱۴۰ هزار طلب/);

    // Locked and opened again, everything is still there. Whoever has a part in something stays; a new one can join.
    await page.reload();
    await app.unlock();
    assert.match(await stands('سارا'), /۲۴۰ هزار بدهی/);
    await app.tap('تغییرِ اسم و آدم‌ها');
    assert.equal(await app.sheet.getByRole('button', { name: /^برداشتنِ/ }).count(), 0);
    assert.equal(await app.sheet.getByRole('button', { name: 'پاک کن' }).count(), 0);
    await app.sheet.getByLabel('اسمِ نفرِ بعد').fill('امید');
    await app.sheet.getByLabel('اسمِ نفرِ ۱', { exact: true }).fill('سارا ک');
    await app.pick('ذخیره');
    await app.sheet.waitFor({ state: 'detached' });
    assert.match(await stands('امید'), /صاف/);
    await stands('سارا ک');

    // An old cost opens with everything as it was written.
    await page.locator('.row', { hasText: 'تو و رضا دادند' }).click();
    assert.equal(await app.sheet.getByRole('group', { name: 'هر کس چقدر داد' }).getByLabel('رضا، به تومان').inputValue(), '۴۰۰٬۰۰۰');
    assert.equal(await app.sheet.getByRole('group', { name: 'سهمِ هر کس' }).getByLabel('سارا ک، به تومان').inputValue(), '۲۰۰٬۰۰۰');
    await app.pick('سهم‌ها فرق دارد');
    await who('برای کی بود؟').getByRole('button', { name: 'همه' }).click();
    await who('برای کی بود؟').getByRole('button', { name: 'همه' }).click();
    await app.sheet.getByText('دستِ‌کم یک نفر را بزن.').waitFor();
    await who('برای کی بود؟').getByRole('button', { name: 'رضا' }).click();
    await app.pick('ذخیره');
    await app.sheet.waitFor({ state: 'detached' });
    assert.match(await stands('رضا'), /۲۰۰ هزار بدهی/);

    // Moved between the own accounts, as it seemed at first. It was for the others, and the fee went with it.
    await app.go('home');
    const before = await app.pocket();
    await page.locator('.nav .add').click();
    await app.pick('جابه‌جا کردم');
    await app.type('500000');
    await app.sheet.getByRole('button', { name: /^کارمزد/ }).click();
    await app.type('900');
    await app.pick('تمام');
    await app.pick('ثبتِ جابه‌جایی');
    await app.sheet.waitFor({ state: 'detached' });
    assert.equal(await app.pocket(), before - 900);
    await page.locator('.row.move').first().click();
    await app.pick('خرج کردم');
    await app.pick('دُنگی');
    await app.pick('ثبت');
    await app.sheet.waitFor({ state: 'detached' });
    assert.equal(await app.pocket(), before - 500_000);
    await page.locator('.row', { hasText: '۵۰۰٬۰۰۰ دادی' }).click();
    await app.pick('پاک کن');
    await app.sheet.waitFor({ state: 'detached' });
    await page.locator('.row', { hasText: 'نفر' }).first().click();
    await page.locator('h1', { hasText: 'با سارا' }).waitFor();

    // Over: put away, and still there.
    await app.tap('تغییرِ اسم و آدم‌ها');
    await app.sheet.getByText('تمام شد؛ کنارش بگذار').click();
    await app.pick('ذخیره');
    await app.sheet.waitFor({ state: 'detached' });
    await app.go('home');
    assert.equal(await page.locator('.row', { hasText: 'نفر' }).count(), 0);
    await app.go('accounts');
    await page.getByText('کنار گذاشته‌ها (۱)').click();
    await page.locator('.row', { hasText: '۵ نفر' }).click();
    await page.locator('h1', { hasText: 'با سارا و رضا و بقیه' }).waitFor();
  },

  /** What is looked for is found in every month, and however much that is, it is there at once. */
  async search({ open }) {
    const app = await open();
    const { page } = app;
    await app.tap('اول یک نمونه ببینم');
    await page.locator('.purse').waitFor();
    await app.go('spending');
    const rows = page.locator('.days .row');
    await rows.first().waitFor();
    const month = await rows.count();
    await app.tap('جست‌وجو', true);
    const field = page.getByRole('searchbox');
    await field.fill('تاکسی');
    await page.waitForFunction((n) => document.querySelectorAll('.days .row').length > n, month);
    assert.ok((await rows.allInnerTexts()).every((text) => text.includes('تاکسی')));
    // The keyboard of another language writes some letters and all digits in its own way.
    const taxis = await rows.count();
    await field.fill('60000 تاكسي');
    await page.waitForFunction((n) => { const now = document.querySelectorAll('.days .row').length; return now > 0 && now <= n; }, taxis);
    assert.ok((await rows.allInnerTexts()).every((text) => text.includes('تاکسی') && text.includes('۶۰٬۰۰۰')));
    await field.fill('چیزی که نیست');
    await page.getByText('چیزی با این کلمه‌ها پیدا نشد.').waitFor();
    // Too much to draw at once: the newest first, and the rest with a tap.
    await field.fill('ا');
    const more = app.button('قدیمی‌تر');
    await more.waitFor();
    const [first, rest] = [await rows.count(), number(await more.innerText())];
    assert.ok(first >= 60 && first < 75, `${first} at once`);
    await more.click();
    await more.waitFor({ state: 'detached' });
    assert.equal(await rows.count(), first + rest);
    await field.fill('ان');
    await page.waitForFunction((n) => document.querySelectorAll('.days .row').length < n, first);
    await field.fill('ا');
    await more.waitFor();
    assert.equal(await rows.count(), first, 'another search starts with all that was shown before');
    await app.tap('بستنِ جست‌وجو');
    await more.waitFor({ state: 'detached' });
    assert.equal(await rows.count(), month);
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
      await page.locator('.ring-cell').first().click();
      await app.sheet.waitFor();
      await close();
      await page.locator('dialog').waitFor({ state: 'detached' });
      await page.locator('.rings').waitFor({ timeout: 2_000 });
    }
    await page.goBack();
    await page.locator('.purse').waitFor();
    // A link inside a sheet leads on, and is not undone by the sheet closing.
    await app.go('budget');
    await page.locator('.ring-cell').first().click();
    await app.pick('خرج‌هایش');
    await page.locator('dialog').waitFor({ state: 'detached' });
    await page.waitForTimeout(200);
    await page.locator('.only').waitFor({ timeout: 2_000 });

    // A page that is asked for in the same moment a sheet closes: the step back of the sheet does not undo it.
    await app.go('home');
    await page.locator('.nav .add').click();
    await app.sheet.waitFor();
    await page.evaluate(() => { document.querySelector('dialog[open] .round').click(); document.querySelector('.tab-budget').click(); });
    await page.locator('.rings').waitFor({ timeout: 2_000 });
    await page.waitForTimeout(400);
    assert.equal(await page.evaluate(() => location.hash), '#/budget');
    await page.goBack();
    await page.locator('.purse').waitFor({ timeout: 2_000 });

    // Closed by mistake, in any way: what was typed can be had back just as it was, for as long as that is offered.
    const back = page.locator('.toast', { hasText: 'ثبت نشد' }).getByRole('button', { name: 'برگردان' });
    const typed = async () => {
      assert.equal(latin(await app.sheet.locator('.digits').innerText()).replace(/\D/g, ''), '62000');
      await app.sheet.getByRole('button', { name: /کفش/ }).waitFor();
      assert.equal(await app.sheet.locator('.sheet-body').evaluate((body) => body.scrollTop), 0, 'it came back with the amount out of sight');
    };
    await add.click();
    await app.type('62000');
    await app.sheet.getByRole('button', { name: /^یادداشت/ }).click();
    await app.sheet.getByRole('textbox', { name: 'یادداشت' }).fill('کفش');
    await app.pick('تمام');
    for (const close of [() => page.keyboard.press('Escape'), () => page.goBack(), () => app.sheet.getByRole('button', { name: 'بستن' }).click(), () => page.locator('.shade').click({ position: { x: 20, y: 8 } })]) {
      await typed();
      await close();
      await app.sheet.waitFor({ state: 'detached' });
      await back.click();
      await app.sheet.waitFor();
    }
    await typed();
    // Also after something else was opened in the meantime, and it is saved like any other. After that nothing is offered.
    await page.keyboard.press('Escape');
    await app.sheet.waitFor({ state: 'detached' });
    await add.click();
    assert.equal(await app.sheet.locator('.digits').count(), 0, 'a new one starts with what was closed');
    await back.click();
    await typed();
    const had = await app.pocket();
    await app.pick('لباس');
    await app.sheet.waitFor({ state: 'detached' });
    await app.toast('لباس ثبت شد');
    assert.equal(await app.pocket(), had - 62_000);
    await page.locator('dialog').waitFor({ state: 'detached' });
    // An old item with something changed in it. Nothing changed, nothing said.
    await page.locator('.home-b .row').first().click();
    await app.sheet.getByText('ویرایش').waitFor();
    await page.keyboard.press('Escape');
    await app.sheet.waitFor({ state: 'detached' });
    assert.equal(await page.locator('.toast', { hasText: 'نشد' }).count(), 0);
    await page.locator('.home-b .row').first().click();
    await app.pick('هدیه');
    await page.keyboard.press('Escape');
    await page.locator('.toast', { hasText: 'تغییر ذخیره نشد' }).getByRole('button', { name: 'برگردان' }).click();
    assert.equal(await app.sheet.getByRole('button', { name: 'هدیه', exact: true }).getAttribute('aria-pressed'), 'true');
    await app.pick('ذخیره');
    await app.toast('تغییر ذخیره شد');
    assert.match(await app.text('.home-b .row'), /کفش.*۶۲٬۰۰۰/);
    // Not taken: it is gone together with the offer, after a while or with a tap on the words.
    for (const end of [() => page.clock.runFor(8_000), () => page.locator('.toast').getByText('ثبت نشد').click()]) {
      await add.click();
      await app.type('5000');
      await page.keyboard.press('Escape');
      await back.waitFor();
      await end();
      await back.waitFor({ state: 'detached', timeout: 2_000 });
      await page.locator('dialog').waitFor({ state: 'detached' });
    }

    // On an iPhone a swipe along the edge must find nothing old to bring back.
    const iphone = await open({ userAgent: IPHONE });
    await iphone.tap('اول یک نمونه ببینم');
    await iphone.page.locator('.purse').waitFor();
    const before = await iphone.page.evaluate(() => history.length);
    for (const tab of ['budget', 'accounts', 'spending', 'home']) await iphone.page.locator(`.tab-${tab}`).click();
    await iphone.page.locator('.nav .add').click();
    await iphone.sheet.waitFor();
    await iphone.page.keyboard.press('Escape');
    await iphone.page.locator('dialog').waitFor({ state: 'detached' });
    await iphone.page.locator('.share').first().click();
    await iphone.page.locator('.only').waitFor();
    assert.equal(await iphone.page.evaluate(() => history.length), before, 'the way through the app is kept in the history');

    // The page answers again as soon as a sheet begins to leave, and not only when it is gone.
    await iphone.page.locator('.nav .add').click();
    await iphone.sheet.waitFor();
    const [leaving, answers] = await iphone.page.evaluate(async () => {
      dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      for (let i = 0; i < 50 && !document.querySelector('dialog[data-leaving]'); i++) await null;
      const tab = document.querySelector('.tab-budget');
      const { left, top, width, height } = tab.getBoundingClientRect();
      return [document.querySelectorAll('dialog[data-leaving]').length, tab.contains(document.elementFromPoint(left + width / 2, top + height / 2))];
    });
    assert.equal(leaving, 1);
    assert.ok(answers, 'the page waits until the sheet is gone');
  },

  /** A finger that lands near the edge of a button, and rests as long as a thumb does, is answered. */
  async taps({ open }) {
    const press = async (where, selector, sheet = false) => {
      const app = await open();
      const { page } = app;
      await app.tap('اول یک نمونه ببینم');
      await page.locator('.purse').waitFor();
      for (let i = 0; i < 6; i++) {
        for (const edge of [0, 1]) {
          await app.go(where);
          if (sheet && !(await app.sheet.count())) await page.locator('.nav .add').click();
          await page.waitForTimeout(500);
          const el = page.locator(selector).nth(i);
          if (!(await el.count()) || !(await el.isVisible())) continue;
          await el.scrollIntoViewIfNeeded();
          const spot = await el.evaluate((e, edge) => {
            const b = e.getBoundingClientRect();
            const x = b.left + b.width / 2;
            const ys = Array.from({ length: Math.floor(b.height) }, (_, n) => b.top + n + 0.5).filter((y) => document.elementFromPoint(x, y)?.closest('button') === e);
            window.answered = 0;
            e.addEventListener('click', () => { window.answered++; }, { once: true, capture: true });
            return ys.length > 3 ? { x, y: edge ? ys.at(-2) : ys[1] } : null;
          }, edge);
          if (!spot) continue;
          await page.mouse.move(spot.x, spot.y);
          await page.mouse.down();
          await page.waitForTimeout(120);
          await page.mouse.up();
          assert.equal(await page.evaluate(() => window.answered), 1, `${selector} number ${i + 1} does not answer near its ${edge ? 'lower' : 'upper'} edge`);
          await page.keyboard.press('Escape');
          await page.locator('dialog').waitFor({ state: 'detached' });
        }
      }
    };
    await Promise.all([
      press('home', '.nav button'), press('home', '.share, .others, .notice, .link'), press('budget', '.ring-cell, .plain'),
      press('accounts', '.card, .plain'), press('home', '.sheet .tile, .sheet .chip', true), press('home', '.sheet .often button, .sheet .round', true),
    ]);
  },

  /** Two quick taps that were meant as one do one thing, although after the first something else lies under the finger. */
  async twice({ open }) {
    const app = await open();
    const { page } = app;
    const quick = async (el, times = 2, apart = 110) => {
      await page.waitForTimeout(600); // everything has come to rest
      const { x, y, width, height } = await el.boundingBox();
      for (let i = 0; i < times; i++) {
        if (i) await page.waitForTimeout(apart);
        await page.mouse.click(x + width / 2, y + height / 2);
      }
      await page.waitForTimeout(400);
    };
    await app.start({ 'سامان': '20000000', 'ملت': '5000000' });

    // An account is chosen, and below it lie the pictures that save.
    await page.locator('.nav .add').click();
    await app.type('300000');
    await page.waitForTimeout(600);
    const tiles = await app.sheet.locator('.tile').evaluateAll((all) => all.map((e) => { const b = e.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom]; }));
    await app.sheet.getByRole('button', { name: /^از حسابِ/ }).click();
    const rows = app.sheet.locator('.choices button');
    await rows.first().waitFor();
    let row;
    for (const one of await rows.all()) {
      const { x, y, width, height } = await one.boundingBox();
      if (tiles.some(([l, t, r, b]) => x + width / 2 > l && x + width / 2 < r && y + height / 2 > t && y + height / 2 < b)) row = one;
    }
    assert.ok(row, 'no account lies over a picture, so this shows nothing');
    const name = await row.locator('b').innerText();
    await quick(row);
    assert.equal(await app.sheet.count(), 1, 'it was saved under whatever picture lay there');
    await app.sheet.getByRole('button', { name: `از حسابِ: ${name}` }).waitFor();
    await page.keyboard.press('Escape');
    await app.sheet.waitFor({ state: 'detached' });
    await page.locator('.toast').getByText('ثبت نشد').click();

    // Two without a name: the second one is still asked about.
    await app.add(310_000, 'بعداً می‌گویم');
    await app.add(320_000, 'بعداً می‌گویم');
    await app.tap('اسم بگذار');
    await app.sheet.getByText('۲ مورد مانده').waitFor();
    await quick(app.sheet.locator('.tile').first());
    await app.sheet.getByText('همین یکی مانده').waitFor();
    await app.pick('هدیه');
    await app.sheet.waitFor({ state: 'detached' });

    // The button at the end of a sheet lies over the bar, and there is the one that opens the next sheet.
    await page.locator('.nav .add').click();
    await app.pick('جابه‌جا کردم');
    await app.type('100000');
    await page.evaluate(() => document.activeElement.blur());
    await page.waitForTimeout(500);
    await quick(app.sheet.getByRole('button', { name: 'ثبتِ جابه‌جایی' }));
    assert.equal(await app.sheet.count(), 0, 'the second tap went through the sheet that was leaving');

    // Between others: one payment is written, and not the next one, which moves up to the same place.
    await app.go('accounts');
    await app.tap('جمعِ تازه');
    await app.sheet.getByLabel('اسمِ نفرِ بعد').fill('سارا، رضا، مینا');
    await app.pick('بساز');
    await page.locator('h1', { hasText: 'با سارا' }).waitFor();
    await page.locator('.nav .add').click();
    await app.type('900000');
    await app.sheet.getByRole('group', { name: 'کی داد؟' }).getByRole('button', { name: 'رضا' }).click();
    await app.sheet.getByRole('group', { name: 'برای کی بود؟' }).getByRole('button', { name: 'تو', exact: true }).click();
    await app.pick('ثبت');
    await app.sheet.waitFor({ state: 'detached' });
    const pays = page.locator('.settle li');
    assert.equal(await pays.count(), 2);
    await quick(pays.first().getByRole('button', { name: 'داد' }));
    assert.equal(await pays.count(), 1, 'one of them was not asked about, or none was written');
    assert.equal(await page.locator('.row.move').count(), 1);
    // As fast as it goes, before the first one is written.
    await pays.first().getByRole('button', { name: 'داد' }).dblclick();
    await page.getByText('همه صاف‌اند').waitFor();
    assert.equal(await page.locator('.row.move').count(), 2, 'the same payment was written twice');

    // A message that is not needed, and the next one is asked about at the same place.
    await app.go('home');
    await page.locator('.offer').getByRole('button', { name: 'وصل کن' }).click();
    const message = (n) => `بانک نمونه\nخرید: ${n}50,000\nحساب: 40015577\nمانده: 197,550,000\n1405/10/07-09:0${n}`;
    await app.sheet.getByLabel('متنِ پیامک').fill([1, 2, 3].map(message).join('\n###'));
    await app.pick('همین را بخوان');
    await app.sheet.getByText('۳ پیامکِ ناآشنا').waitFor();
    await page.waitForTimeout(600);
    await app.sheet.evaluate((d) => {
      window.seen = new Set();
      const look = () => { const now = [...document.querySelectorAll('dialog[open]')].at(-1); if (now) window.seen.add(Math.round(now.getBoundingClientRect().top)); requestAnimationFrame(look); };
      look();
    });
    await quick(app.sheet.getByRole('button', { name: 'لازم نیست' }), 2, 220);
    await app.sheet.locator('.bubble', { hasText: '250,000' }).waitFor({ timeout: 3_000 });
    assert.equal(await page.evaluate(() => window.seen.size), 1, 'the sheet jumps from one message to the next');
    await page.keyboard.press('Escape');
    await app.sheet.waitFor({ state: 'detached' });

    // The same button twice is twice, however quick; and what a label passes on to its box is no second tap.
    await app.go('spending');
    await page.locator('.months strong', { hasText: 'دی' }).waitFor();
    await quick(page.locator('.months').getByRole('button', { name: 'ماهِ قبل' }), 3);
    await page.locator('.months strong', { hasText: 'مهر' }).waitFor();
    await app.go('accounts');
    await page.locator('.card', { hasText: 'ملت' }).click();
    const box = app.sheet.getByRole('checkbox');
    await app.sheet.getByText('دیگر از این حساب استفاده نمی‌کنم').click();
    assert.ok(await box.isChecked());
    await page.waitForTimeout(500);
    await box.click();
    assert.ok(!(await box.isChecked()));
  },

  /** What the user says about their money stays true, whatever a message or they themselves add to it later. */
  async truth({ open }) {
    const app = await open();
    const { page } = app;
    await app.start();
    const told = (what, amount, left, time) => `بانک نمونه\n${what}: ${amount}\nحساب: 40015577\nمانده: ${left}\n1405/10/07-${time}`;
    const read = async (...messages) => {
      await app.go('settings');
      await page.locator('.item', { hasText: 'پیامکش را بچسبان' }).getByRole('button', { name: 'وصل کن' }).click();
      await app.sheet.getByLabel('متنِ پیامک').fill(messages.join('\n###'));
      await app.pick('همین را بخوان');
    };
    const later = async () => {
      await app.sheet.locator('.ask').first().waitFor();
      await page.keyboard.press('Escape');
      await app.sheet.waitFor({ state: 'detached' });
    };
    const apart = page.locator('.notice', { hasText: 'با پیامکِ بانک نمی‌خواند' });
    await read(told('خرید', '1,000,000', '199,000,000', '10:00'));
    await app.pick('سامان');
    await app.pick('وصلش کن');
    await app.pick('بعداً');
    await later();

    // The bank has less than the app: two things were not written down. By hand and one after the other, they explain it.
    await read(told('خرید', '500,000', '196,200,000', '10:20'));
    await later();
    await app.go('home');
    await apart.waitFor();
    await app.add(110_000, 'رفت‌وآمد');
    await apart.waitFor();
    await app.add(120_000, 'شام و کافه');
    await apart.waitFor({ state: 'detached' });
    assert.equal(await app.pocket(), 20_120_000);

    // What is really there is typed in. The messages from before that explain it a little later do not count once more.
    await page.clock.setSystemTime('2026-12-28T12:00:00+03:30');
    await app.go('accounts');
    await page.locator('.card', { hasText: 'سامان' }).click();
    await page.getByLabel('الان واقعاً چقدر در این حساب است؟، به تومان').fill('19000000');
    await app.sheet.getByText('۶۲۰٬۰۰۰ تومان کمتر').waitFor();
    await app.pick('ذخیره');
    await app.sheet.waitFor({ state: 'detached' });
    await read(told('خرید', '4,000,000', '192,200,000', '11:00'));
    await later();
    await app.go('home');
    assert.equal(await app.pocket(), 19_500_000, 'the purchase was counted twice');
    await page.locator('.home-b .row', { hasText: '۲۲۰٬۰۰۰' }).waitFor();
    await read(told('خرید', '2,200,000', '190,000,000', '11:30'));
    await later();
    await app.go('home');
    assert.equal(await app.pocket(), 19_500_000);
    assert.equal(await page.locator('.home-b .row', { hasText: 'فاصله' }).count(), 0, 'nothing is missing any more');
    assert.equal(await apart.count(), 0);

    // What is bought again and again: one tap, but from the account and with the words that were chosen in this sheet.
    for (let i = 0; i < 2; i++) await app.add(90_000, 'رفت‌وآمد');
    await page.locator('.nav .add').click();
    await app.sheet.getByRole('button', { name: /^یادداشت/ }).click();
    await app.sheet.getByRole('textbox', { name: 'یادداشت' }).fill('تا فرودگاه');
    await app.pick('تمام');
    await app.sheet.getByRole('button', { name: /^از حسابِ/ }).click();
    await app.sheet.locator('.choices button', { hasText: 'پولِ نقد' }).click();
    await app.sheet.locator('.often button', { hasText: '۹۰٬۰۰۰' }).click();
    await app.sheet.waitFor({ state: 'detached' });
    assert.match(await app.text('.home-b .row'), /تا فرودگاه امروز، رفت‌وآمد، پولِ نقد.*۹۰٬۰۰۰/);

    // What went out turns out to have come in: it is no cost of anything any more.
    const spent = number(await app.spentOn('رفت‌وآمد'));
    await page.locator('.home-b .row').first().click();
    await app.pick('پول آمد');
    await app.pick('هدیه');
    await app.pick('ذخیره');
    await app.sheet.waitFor({ state: 'detached' });
    assert.equal(number(await app.spentOn('رفت‌وآمد')), spent - 90);

    // The hour of something new, also of something shared.
    await page.locator('.nav .add').click();
    await app.type('60000');
    await app.sheet.getByRole('button', { name: /^از حسابِ/ }).click();
    await app.sheet.locator('.choices button', { hasText: 'سامان' }).click();
    await app.sheet.getByRole('button', { name: /^زمان/ }).click();
    await app.sheet.locator('input[type=time]').fill('11:45');
    await app.sheet.getByRole('button', { name: 'زمان: امروز، ۱۱:۴۵' }).click();
    await app.pick('دُنگی');
    await app.sheet.getByLabel('اسمِ نفرِ بعد').fill('سارا');
    await app.pick('ادامه');
    await app.sheet.getByRole('button', { name: 'زمان: امروز، ۱۱:۴۵' }).click();
    await app.sheet.locator('input[type=time]').fill('11:50');
    await app.sheet.getByText('موجودیِ واقعیِ حساب را خودت نوشته‌ای').waitFor();
    const had = await app.pocket();
    await app.pick('ثبت');
    await app.sheet.waitFor({ state: 'detached' });
    assert.equal(await app.pocket(), had);
  },

  /** Questions about what is written down already: each one stands alone, and the answer changes just what it says. */
  async said({ open }) {
    const app = await open();
    const { page } = app;
    await app.start({ 'سامان': '20000000', 'ملت': '5000000' });
    const told = (what, amount, left, time) => `بانک نمونه\n${what}: ${amount}\nحساب: 40015577\nمانده: ${left}\n1405/10/07-${time}`;
    const inIt = async (name) => {
      await app.go('accounts');
      return number(await app.text(`.card:has-text("${name}")`));
    };
    const read = async (...messages) => {
      await app.go('settings');
      await page.locator('.item', { hasText: 'پیامکش را بچسبان' }).getByRole('button', { name: 'وصل کن' }).click();
      await app.sheet.getByLabel('متنِ پیامک').fill(messages.join('\n###'));
      await app.pick('همین را بخوان');
    };
    await page.clock.setSystemTime('2026-12-28T12:00:00+03:30');
    await read(told('خرید', '1,000,000', '199,000,000', '10:00'), told('خرید', '2,000,000', '197,000,000', '10:10'), told('خرید', '3,000,000', '194,000,000', '10:20'), told('واریز', '7,000,000', '201,000,000', '10:30'));
    await app.pick('سامان');
    await app.pick('وصلش کن');
    await app.pick('بعداً');

    // One question at a time, and its answer goes to what it asked about.
    const questions = () => app.sheet.locator('.ask b').allInnerTexts();
    for (const [amount, name] of [['۱۰۰٬۰۰۰', 'رفت‌وآمد'], ['۲۰۰٬۰۰۰', 'لباس'], ['۳۰۰٬۰۰۰', 'هدیه']]) {
      await app.sheet.locator('.ask b', { hasText: amount }).waitFor();
      assert.equal((await questions()).length, 1, 'an earlier question is still there');
      await app.pick(name);
    }
    await app.sheet.locator('.ask b', { hasText: '۷۰۰٬۰۰۰' }).waitFor();
    assert.equal((await questions()).length, 1);

    // Money that came in and is called a move came into the same account.
    await app.pick('تغییر');
    await app.pick('جابه‌جا کردم');
    assert.deepEqual((await app.sheet.locator('.chip').allInnerTexts()).slice(0, 2), ['از ملت', 'به سامان']);
    await app.pick('ذخیره');
    await app.sheet.waitFor({ state: 'detached' });
    assert.deepEqual([await inIt('سامان'), await inIt('ملت')], [20_100_000, 4_300_000]);
    await app.go('home');
    for (const [name, amount] of [['رفت‌وآمد', 100], ['لباس', 200], ['هدیه', 300]]) assert.equal(number(await app.spentOn(name)), amount);

    // The key that ends the amount does not choose what it was for.
    await page.locator('.nav .add').click();
    await app.type('45000');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(400);
    assert.equal(await app.sheet.count(), 1, 'one key has done two things');
    assert.ok(await page.evaluate(() => document.activeElement.matches('.tile')));
    await page.keyboard.press('Escape');
    await app.sheet.waitFor({ state: 'detached' });

    // By hand after its message was read: it is the same thing, and gets its name.
    await read(told('خرید', '4,500,000', '196,500,000', '11:10'));
    await app.sheet.locator('.ask').first().waitFor();
    await page.keyboard.press('Escape');
    await app.sheet.waitFor({ state: 'detached' });
    const rows = async () => {
      await app.go('spending');
      await page.locator('.days .row').first().waitFor();
      return page.locator('.days .row').count();
    };
    const count = await rows();
    await page.locator('.nav .add').click();
    await app.type('450000');
    const same = app.sheet.getByRole('checkbox', { name: /پیامکش ساعتِ ۱۱:۱۰ آمد/ });
    if (!(await same.count())) {
      await app.sheet.getByRole('button', { name: /^از حسابِ/ }).click();
      await app.sheet.locator('.choices button', { hasText: 'سامان' }).click();
    }
    assert.ok(await same.isChecked());
    await app.pick('شام و کافه');
    await app.toast('با پیامکش یکی شد');
    assert.equal(await rows(), count);
    assert.equal(await inIt('سامان'), 19_650_000);

    // What is really there is typed in. A part of what is missing is a part of it only when the user says so.
    await page.locator('.card', { hasText: 'سامان' }).click();
    await page.getByLabel('الان واقعاً چقدر در این حساب است؟، به تومان').fill('19350000');
    await app.pick('ذخیره');
    await app.sheet.waitFor({ state: 'detached' });
    await page.clock.setSystemTime('2026-12-28T12:05:00+03:30');
    await page.locator('.nav .add').click();
    await app.type('110000');
    const part = app.sheet.getByRole('checkbox', { name: /جزوِ همان ۳۰۰٬۰۰۰ تومانی/ });
    assert.ok(!(await part.isChecked()));
    await part.click();
    await app.pick('هدیه');
    await app.sheet.waitFor({ state: 'detached' });
    assert.equal(await inIt('سامان'), 19_350_000);
    // The rest of it was partly something else. The number that was typed in is still true.
    await app.go('home');
    await page.locator('.home-b .row', { hasText: '۱۹۰٬۰۰۰' }).click();
    await app.sheet.getByLabel('مبلغ، به تومان').fill('150000');
    await app.pick('باشگاه');
    await app.pick('ذخیره');
    await app.toast('۴۰ هزار تومانِ دیگر هنوز اسم ندارد');
    assert.equal(await inIt('سامان'), 19_350_000);
  },

  /** Messages that were connected to the wrong account take everything along that the app made of them, and back again. */
  async moved({ open }) {
    const app = await open();
    const { page } = app;
    await app.start({ 'سامان': '20000000', 'ملت': '5000000' });
    const inIt = async (name) => {
      await app.go('accounts');
      return number(await app.text(`.card:has-text("${name}")`));
    };
    const connect = async (...messages) => {
      await app.go('settings');
      await page.locator('.item', { hasText: 'پیامکش را بچسبان' }).getByRole('button', { name: 'وصل کن' }).click();
      await app.sheet.getByLabel('متنِ پیامک').fill(messages.join('\n###'));
      await app.pick('همین را بخوان');
      await app.sheet.getByText('این پیامک را یادم بده').waitFor();
    };
    const close = async () => {
      await app.sheet.locator('.ask').first().waitFor();
      await page.keyboard.press('Escape');
      await app.sheet.waitFor({ state: 'detached' });
    };
    // The bank kept 1,000 toman without a word.
    await connect('بانک نمونه\nخرید: 1,000,000\nحساب: 40015577\nمانده: 49,000,000\n1405/10/07-10:00', 'بانک نمونه\nخرید: 500,000\nحساب: 40015577\nمانده: 48,490,000\n1405/10/07-10:05');
    await app.pick('سامان');
    await app.pick('وصلش کن');
    await app.pick('بعداً');
    await close();
    assert.deepEqual([await inIt('سامان'), await inIt('ملت')], [19_849_000, 5_000_000]);
    await app.go('settings');
    await page.locator('.item', { hasText: 'سامان' }).getByRole('button', { name: 'تغییر' }).click();
    await app.pick('ملت');
    await app.toast('رفت به حسابِ ملت');
    assert.deepEqual([await inIt('سامان'), await inIt('ملت')], [20_000_000, 4_849_000]);
    await app.tap('برگردان');
    await page.locator('.toast').waitFor({ state: 'detached' });
    assert.deepEqual([await inIt('سامان'), await inIt('ملت')], [19_849_000, 5_000_000]);

    // Neither a day nor what was left is in these, and what is in the new account was typed in just now: it knows of both.
    await connect('کیف نمونه\n120,000 ریال از کیفِ شما پرید', 'کیف نمونه\n80,000 ریال از کیفِ شما پرید');
    await app.pick('حسابِ تازه');
    await app.sheet.getByLabel('اسمِ حساب').fill('کیفِ پول');
    await app.sheet.getByLabel('الان چقدر در آن است؟، به تومان').fill('700000');
    await app.pick('وصلش کن');
    await close();
    assert.equal(await inIt('کیفِ پول'), 700_000);
    await app.go('spending');
    await page.locator('.days .row', { hasText: '۱۲٬۰۰۰' }).waitFor();
    await page.locator('.days .row', { hasText: '۸٬۰۰۰' }).waitFor();
  },

  /** Whatever was a mistake has a way back, and what belongs to something that is over is not offered any more. */
  async ways({ open }) {
    const app = await open();
    const { page } = app;
    await app.tap('اول یک نمونه ببینم');
    await page.locator('.purse').waitFor();
    await app.add(75_000, 'هدیه');
    await page.locator('.toast').getByRole('button', { name: 'برگردان' }).waitFor();
    await app.tap('با عددهای خودم شروع کن');
    await app.button('شروع کن').waitFor();
    await page.locator('.toast').waitFor({ state: 'detached', timeout: 2_000 });
    await app.start();
    assert.equal(await app.pocket(), 20_500_000);

    // Closed with something in it, and then something else is typed: now the way back would throw that away.
    const back = page.locator('.toast', { hasText: 'ثبت نشد' });
    await page.locator('.nav .add').click();
    await app.type('5000');
    await page.keyboard.press('Escape');
    await back.waitFor();
    await page.locator('.nav .add').click();
    await back.waitFor();
    await app.type('6000');
    await back.waitFor({ state: 'detached', timeout: 2_000 });
    await page.keyboard.press('Escape');
    await back.getByRole('button', { name: 'برگردان' }).click();
    assert.equal(latin(await app.sheet.locator('.digits').innerText()).replace(/\D/g, ''), '6000');
    // Taken along into the sheet for shared costs, it is still not saved.
    await app.pick('دُنگی');
    await app.sheet.getByLabel('اسمِ نفرِ بعد').waitFor();
    await page.keyboard.press('Escape');
    await back.getByRole('button', { name: 'برگردان' }).click();
    await app.sheet.getByLabel('اسمِ نفرِ بعد').fill('سارا');
    await app.pick('ادامه');
    await app.sheet.getByText('نفری ۳٬۰۰۰ تومان').waitFor();
    await app.sheet.getByRole('button', { name: 'بستن' }).click();
    await back.getByRole('button', { name: 'برگردان' }).click();
    await app.sheet.getByText('نفری ۳٬۰۰۰ تومان').waitFor();
    await page.keyboard.press('Escape');
    await back.locator('span').last().click();
    await back.waitFor({ state: 'detached' });

    // A letter that opens a new item does nothing as long as any sheet is open.
    await app.go('settings');
    await app.button('عوض کن', true).click();
    await app.sheet.locator('h2').waitFor();
    await page.evaluate(() => document.activeElement.blur());
    await page.keyboard.press('n');
    await page.waitForTimeout(200);
    assert.equal(await app.sheet.count(), 1);
    await page.keyboard.press('Escape');
    await app.sheet.waitFor({ state: 'detached' });

    // A category that is not shown can be shown again.
    await app.go('budget');
    const cell = page.locator('.ring-cell', { hasText: 'باشگاه' });
    await cell.click();
    await app.sheet.getByText('نشانش نده').click();
    await app.pick('ذخیره');
    await app.sheet.waitFor({ state: 'detached' });
    assert.equal(await cell.count(), 0);
    await page.getByText('دسته‌های پنهان (۱)').click();
    await page.locator('.more .row', { hasText: 'باشگاه' }).click();
    assert.ok(await app.sheet.getByRole('checkbox', { name: /نشانش نده/ }).isChecked());
    await app.sheet.getByText('نشانش نده').click();
    await app.pick('ذخیره');
    await app.sheet.waitFor({ state: 'detached' });
    await cell.waitFor();
    assert.equal(await page.getByText('دسته‌های پنهان').count(), 0);

    // One account has to stay in use.
    await app.go('accounts');
    await page.locator('.card.cash').click();
    await app.sheet.getByText('دیگر از این حساب استفاده نمی‌کنم').click();
    await app.pick('ذخیره');
    await app.sheet.waitFor({ state: 'detached' });
    await page.locator('.card', { hasText: 'سامان' }).click();
    await app.sheet.getByText('تنها حسابی است که داری').waitFor();
    assert.equal(await app.sheet.getByRole('checkbox').count(), 0);
    assert.equal(await app.sheet.getByRole('button', { name: 'پاک کن' }).count(), 0);
    await page.keyboard.press('Escape');
    await app.sheet.waitFor({ state: 'detached' });

    // A message that is not needed: said by mistake, it is asked about again, at once or whenever it is pasted again.
    const message = 'بانک نمونه\nخرید: 2,450,000\nحساب: 40015577\nمانده: 197,550,000\n1405/10/07-10:00';
    const paste = async () => {
      await app.go('settings');
      await page.locator('.item', { hasText: 'پیامکش را بچسبان' }).getByRole('button', { name: 'وصل کن' }).click();
      await app.sheet.getByLabel('متنِ پیامک').fill(message);
      await app.pick('همین را بخوان');
    };
    const asked = app.sheet.getByText('این پیامک را یادم بده');
    await paste();
    await asked.waitFor();
    await app.pick('لازم نیست');
    await app.sheet.waitFor({ state: 'detached' });
    await page.locator('.toast', { hasText: 'این پیامک را کنار گذاشتم' }).getByRole('button', { name: 'برگردان' }).click();
    await asked.waitFor();
    await app.pick('لازم نیست');
    await app.sheet.waitFor({ state: 'detached' });
    await paste();
    await page.locator('.toast', { hasText: 'کنار گذاشته بودی' }).getByRole('button', { name: 'باز هم بپرس' }).click();
    await asked.waitFor();
    // With another one to ask about, the way back stands in the sheet and not over the question.
    await page.keyboard.press('Escape');
    await app.sheet.waitFor({ state: 'detached' });
    await page.locator('.toast').waitFor({ state: 'detached' });
    await page.locator('.item', { hasText: 'پیامکش را بچسبان' }).getByRole('button', { name: 'وصل کن' }).click();
    await app.sheet.getByLabel('متنِ پیامک').fill(`${message}\n###بانک دیگر\nخرید: 310,000\nحساب: 70015500\nمانده: 8,000,000\n1405/10/07-10:05`);
    await app.pick('همین را بخوان');
    await app.sheet.locator('.bubble', { hasText: '2,450,000' }).waitFor();
    await app.pick('لازم نیست');
    await app.sheet.locator('.bubble', { hasText: '310,000' }).waitFor();
    await page.waitForTimeout(300);
    assert.equal(await page.locator('.toast').count(), 0, 'it lies over the next question');
    await app.pick('برگردان');
    await app.sheet.locator('.bubble', { hasText: '2,450,000' }).waitFor();
    // Closed, and asked for again while it is still leaving: it comes back empty, for the next message.
    await page.keyboard.press('Escape');
    await page.locator('.item', { hasText: 'پیامکش را بچسبان' }).getByRole('button', { name: 'وصل کن' }).click();
    await app.sheet.getByLabel('متنِ پیامک').fill(message);
    await app.pick('همین را بخوان');
    await asked.waitFor();
    await app.pick('سامان');
    await app.pick('وصلش کن');
    await app.pick('راهش بینداز');
    await app.pick('انجام شد، بعدی');
    await page.keyboard.press('Escape');
    await app.sheet.waitFor({ state: 'detached' });

    // Begun and not wanted after all: it does not ask for ever.
    await app.go('home');
    const half = page.locator('.notice', { hasText: 'نیمه‌کاره' });
    await half.waitFor();
    await app.tap('بی‌خیالِ راه انداختنِ گوشی');
    await half.waitFor({ state: 'detached' });

    // Something in the app itself breaks: a sheet goes alone, and a page says so and is there again when it works.
    await page.evaluate(() => { const real = Intl.DateTimeFormat.prototype.formatToParts; Intl.DateTimeFormat.prototype.formatToParts = () => { throw new Error('made to break'); }; window.repair = () => { Intl.DateTimeFormat.prototype.formatToParts = real; }; });
    await page.locator('.nav .add').click();
    await page.locator('.toast', { hasText: 'این پنجره خراب شد' }).waitFor();
    await page.evaluate(() => window.repair());
    await page.locator('.purse').waitFor();
    await app.tap('بنویس چه شد');
    await app.sheet.getByLabel('چه شد؟').fill('پنجره بسته شد');
    await app.pick('ثبت');
    await app.sheet.waitFor({ state: 'detached' });
    await app.go('spending');
    await page.locator('.days .row').first().waitFor();
    await page.evaluate(() => { const real = Math.sqrt; Math.sqrt = () => { throw new Error('made to break'); }; window.repair = () => { Math.sqrt = real; }; });
    await app.tap('تقویم');
    await page.getByText('این صفحه باز نشد').waitFor();
    await page.evaluate(() => window.repair());
    await app.tap('دوباره امتحان کن');
    await page.locator('.days .row').first().waitFor();
    await app.go('home');
    assert.equal(await app.pocket(), 19_755_000);
  },

  /** An iPhone moves things smoothly only when nothing but place, size and opacity changes, and on a simple curve. */
  async smooth({ open }) {
    const app = await open({ prepare: (page) => page.addInitScript(() => {
      const LIGHT = new Set(['transform', 'translate', 'rotate', 'scale', 'opacity', 'offset', 'easing', 'composite', 'computedOffset', 'color', 'backgroundColor']);
      const SMALL = '.icon, input, select'; // so small that painting them costs nothing
      window.heavy = new Set();
      const look = () => {
        for (const a of document.getAnimations()) {
          const el = a.effect?.target;
          if (a.playState !== 'running' || !el || el.closest(SMALL)) continue;
          const frames = a.effect.getKeyframes();
          const wrong = [...new Set(frames.flatMap((k) => Object.keys(k)))].filter((k) => !LIGHT.has(k));
          if ([a.effect.getTiming().easing, ...frames.map((k) => k.easing)].some((e) => /^(linear|steps)\(/.test(e))) wrong.push('a curve of many points');
          if (el.ownerSVGElement) wrong.push('inside a picture');
          if (wrong.length) window.heavy.add(`${a.animationName ?? a.transitionProperty ?? 'script'} on ${el.className?.baseVal ?? el.className}: ${wrong.join(', ')}`);
        }
        requestAnimationFrame(look);
      };
      look();
    }) });
    const { page } = app;
    await app.tap('اول یک نمونه ببینم');
    await page.waitForTimeout(1_600);
    for (const [amount, what, kind] of [[250_000, 'دوستان', undefined], [900_000, 'هدیه', 'پول آمد'], [70_000, 'بعداً می‌گویم', undefined]]) {
      await app.add(amount, what, kind);
      await page.waitForTimeout(500);
    }
    await app.tap('اسم بگذار');
    await app.pick('دوستان');
    await page.waitForTimeout(400);
    await page.keyboard.press('Escape');
    for (const tab of ['spending', 'budget', 'accounts', 'home']) {
      await page.locator(`.tab-${tab}`).click();
      await page.waitForTimeout(400);
    }
    assert.deepEqual(await page.evaluate(() => [...window.heavy]), []);
  },

  /** The app draws no keys of its own: the keyboard of the phone comes with the sheet, and nothing jumps when it does. */
  async keyboard({ open }) {
    const [height, keys] = [844, 336];
    const app = await open({ prepare: (page) => page.addInitScript((high) => {
      // As on an iPhone: the page stays as tall as it is, and only later the part that is seen is said to be smaller.
      const view = Object.assign(new EventTarget(), { offsetTop: 0, offsetLeft: 0, scale: 1, up: false, comes: true });
      Object.defineProperty(view, 'height', { get: () => document.documentElement.clientHeight - (view.up ? high : 0) });
      Object.defineProperty(window, 'visualViewport', { value: view });
      const follow = () => setTimeout(() => {
        const up = view.comes && Boolean(document.activeElement?.matches('input:not([type=checkbox], [type=radio], [type=time])'));
        if (up === view.up) return;
        view.up = up;
        view.dispatchEvent(new Event('resize'));
      }, 350);
      addEventListener('focusin', follow, true);
      addEventListener('focusout', follow, true);
    }, keys) });
    const { page } = app;
    await app.start();
    const edge = height - keys;
    const typing = () => page.evaluate(() => document.activeElement.inputMode === 'numeric');
    const room = () => app.sheet.evaluate((d) => d.style.getPropertyValue('--keyboard'));
    const atRest = (who = app) => who.sheet.evaluate((d) => Promise.all(d.getAnimations().map((a) => a.finished)).then(() => {}));
    /** Every place the sheet has been in, from now until told. */
    const watch = async () => {
      await app.sheet.evaluate((d) => {
        window.seen = new Set();
        const look = () => { const b = d.getBoundingClientRect(); window.seen.add(`${Math.round(b.top)} to ${Math.round(b.bottom)}`); if (d.isConnected) window.looking = requestAnimationFrame(look); };
        look();
      });
      return () => page.evaluate(() => { cancelAnimationFrame(window.looking); return [...window.seen]; });
    };
    const add = page.locator('.nav .add');

    const scrolled = await page.evaluate(() => { scrollTo(0, 60); return scrollY; });
    await add.click();
    assert.ok(await typing(), 'the keyboard does not come by itself');
    assert.equal(await room(), `${keys}px`, 'no room is made before the keyboard is up');
    await atRest();
    const places = await watch();
    await page.waitForTimeout(600);
    assert.equal((await places()).length, 1, 'the sheet moves when the keyboard comes');
    assert.equal(await page.evaluate(() => scrollY), scrolled, 'the page behind has moved');
    const top = (await app.sheet.boundingBox()).y;
    assert.ok(top >= 40, 'the sheet goes under the clock');
    for (const [i, tile] of (await app.sheet.locator('.tile').all()).entries()) {
      if (i > 9) await tile.scrollIntoViewIfNeeded();
      const box = await tile.boundingBox();
      if (i > 9) assert.ok(box.y >= top, 'a picture is out of sight');
      else assert.ok(box.y + box.height <= edge, 'the first two rows are not in sight above the keyboard');
    }
    await app.pick('پول آمد');
    await app.type('2');
    await app.pick('یعنی ۲ هزار؟');
    await app.sheet.getByText('دو هزار تومان').waitFor();
    assert.ok(await typing(), 'the keyboard goes away while the amount is being typed');

    // What has to be pressed at the end stands on the keyboard, and goes down with it.
    await app.pick('جابه‌جا کردم');
    const end = app.sheet.locator('.sheet-foot .main');
    const endsAt = async (want) => page.waitForFunction(([y]) => { const b = document.querySelector('.sheet-foot .main').getBoundingClientRect(); return b.bottom <= y && b.bottom > y - 40; }, [want]);
    await endsAt(edge);
    await app.sheet.getByRole('button', { name: /^زمان/ }).click(); // needs no keyboard
    await endsAt(height);
    assert.equal(await room(), '0px');
    await end.waitFor();
    await page.keyboard.press('Escape');
    await page.locator('dialog').waitFor({ state: 'detached' });

    // A field far down in a sheet is above the keyboard the moment it is touched, before the phone says anything.
    await app.go('budget');
    await page.locator('.ring-cell').first().click();
    await app.sheet.locator('.change-icon').click();
    await atRest();
    const name = app.sheet.locator('.field input').last();
    await name.evaluate((el) => el.closest('.sheet-in').prepend(Object.assign(document.createElement('div'), { style: 'height: 420px' })));
    const at = await name.evaluate((el) => { el.focus({ preventScroll: true }); return el.getBoundingClientRect().bottom; });
    assert.ok(at < edge && at > top, `the field is at ${Math.round(at)}, the keyboard at ${edge}`);
    await page.evaluate(async () => {
      for (let i = 0; i < 2; i++) await new Promise((next) => requestAnimationFrame(next));
      await Promise.all(document.querySelector('.sheet-in').getAnimations().map((a) => a.finished));
      // Safari says where something in motion is only once per picture, so the last word on it comes with the next one.
      for (let i = 0; i < 2; i++) await new Promise((next) => requestAnimationFrame(next));
    });
    assert.equal(Math.round(await name.evaluate((el) => el.getBoundingClientRect().bottom)), Math.round(at), 'the field does not come to rest where it was promised');
    await page.keyboard.press('Escape');
    await page.locator('dialog').waitFor({ state: 'detached' });

    // Touched by a thumb it is there even earlier: a phone looks where a field is before it says that the field has the
    // focus, and when it is low, the phone moves the whole page.
    await page.evaluate(() => addEventListener('focus', (e) => { if (e.target.matches?.('input')) window.atFocus = Math.round(e.target.getBoundingClientRect().bottom); }, true));
    for (const part of ['input', 'span']) {
      await page.locator('.ring-cell').first().click();
      await atRest();
      await name.evaluate((el) => {
        document.activeElement.blur();
        const high = 640 - el.getBoundingClientRect().bottom;
        el.closest('.sheet-in').prepend(Object.assign(document.createElement('div'), { style: `height: ${high}px` }));
        document.querySelector('.sheet-body').scrollTop = 0;
      });
      await page.waitForFunction(() => ['', '0px'].includes(document.querySelector('dialog[open]').style.getPropertyValue('--keyboard')));
      const low = await app.sheet.locator('.field').last().locator(part).first().boundingBox();
      assert.ok(low.y + low.height > edge, 'the field of this test is not low enough');
      await page.touchscreen.tap(low.x + low.width - 12, low.y + low.height / 2);
      const looked = await page.waitForFunction(() => window.atFocus).then((h) => h.jsonValue());
      assert.ok(looked < edge && looked > top, `the phone sees the field at ${looked} when its ${part} is touched, and the keyboard comes up to ${edge}`);
      await page.evaluate(() => { window.atFocus = 0; });
      await page.keyboard.press('Escape');
      await page.locator('dialog').waitFor({ state: 'detached' });
    }

    // When no keyboard comes, the room for it goes again, and the sheet still does not move.
    await page.evaluate(() => { visualViewport.comes = false; });
    await add.click();
    await atRest();
    const still = await watch();
    await page.waitForFunction(() => document.querySelector('dialog[open]').style.getPropertyValue('--keyboard') === '0px');
    assert.equal((await still()).length, 1);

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
    await atRest(laptop);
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
        const again = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').map((a) => a.animationName).filter((n) => ['land', 'peek', 'wake'].includes(n)));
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
    assert.match(await app.spentOn('سلامت'), /۲۵۰ هزار/);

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
    assert.match(await app.spentOn('سلامت'), /۳۴۰ هزار/);

    // Paid from cash that was never counted: below zero, and set to nothing with one number.
    await page.locator('.nav .add').click();
    await app.type('200000');
    await app.sheet.getByRole('button', { name: /^از حسابِ/ }).click();
    await app.sheet.locator('.choices button', { hasText: 'پولِ نقد' }).click();
    await app.pick('هدیه');
    await app.sheet.waitFor({ state: 'detached' });
    await app.go('accounts');
    await page.locator('.card', { hasText: 'پولِ نقد' }).click();
    const real = page.getByLabel('الان واقعاً چقدر در این حساب است؟، به تومان');
    assert.deepEqual([await real.inputValue(), await real.getAttribute('placeholder')], ['', '−۲۰۰٬۰۰۰']);
    await app.sheet.getByText('۲۰۰٬۰۰۰ تومان کمتر از صفر').waitFor();
    await real.fill('0');
    await app.sheet.getByText('۲۰۰٬۰۰۰ تومان بیشتر').waitFor();
    await app.pick('ذخیره');
    await app.toast('یک واریزِ بی‌نام نوشتم');
    assert.equal(number(await app.text('.card.cash')), 0);
  },

  /** What was bought on the first evening is written down the next morning, by a clock that shows an earlier hour. */
  async firstday({ open }) {
    const app = await open();
    const { page } = app;
    await page.clock.setSystemTime('2026-12-28T21:00:00+03:30');
    await app.start();
    await page.clock.setSystemTime('2026-12-29T09:15:00+03:30');
    await page.clock.runFor(21_000);
    await app.unlock();
    await page.locator('.purse').waitFor();
    // On the day an account began, the hour can change what counts, so the panel with the hour stays open.
    const add = async (amount) => {
      await page.locator('.nav .add').click();
      await app.type(amount);
      await app.sheet.getByRole('button', { name: /^زمان/ }).click();
      await app.sheet.locator('.quick').getByRole('button', { name: 'دیروز', exact: true }).click();
      await app.sheet.locator('input[type=time]').waitFor();
      await page.waitForTimeout(400);
      await app.sheet.getByRole('button', { name: /^زمان/ }).click();
      await app.sheet.locator('.day-pick').waitFor({ state: 'detached' });
    };
    await add('800000');
    assert.equal(await app.sheet.getByText('پیش از شروعِ برنامه').count(), 0);
    await app.pick('شام و کافه');
    await app.sheet.waitFor({ state: 'detached' });
    assert.equal(await app.pocket(), 19_700_000);

    // Shared with others, it is the same evening.
    await add('300000');
    await app.pick('دُنگی');
    await app.sheet.getByLabel('اسمِ نفرِ بعد').fill('سارا');
    await app.pick('ادامه');
    await app.sheet.getByText('نفری ۱۵۰٬۰۰۰ تومان').waitFor();
    await app.pick('ثبت');
    await app.sheet.waitFor({ state: 'detached' });
    assert.equal(await app.pocket(), 19_400_000);

    // And so is money that went from one own account to another.
    await add('1000000');
    await app.pick('جابه‌جا کردم');
    await app.pick('ثبتِ جابه‌جایی');
    await app.sheet.waitFor({ state: 'detached' });
    await app.go('accounts');
    assert.match(await app.text('.card.cash'), /۱٬۵۰۰٬۰۰۰/);

    // Whoever chooses an earlier hour means it, and is told what that does. The way to the others takes it along.
    await app.go('home');
    await add('90000');
    await app.sheet.getByRole('button', { name: /^زمان/ }).click();
    await app.sheet.locator('input[type=time]').fill('18:30');
    await app.sheet.getByText('این ساعت پیش از شروعِ برنامه است').waitFor();
    await app.sheet.getByRole('button', { name: /^زمان/ }).click();
    await app.pick('دُنگی');
    await app.sheet.getByText('این ساعت پیش از شروعِ برنامه است').waitFor();
    await app.pick('ثبت');
    await app.sheet.waitFor({ state: 'detached' });
    assert.equal(await app.pocket(), 19_400_000);
    await add('70000');
    await app.sheet.getByRole('button', { name: /^زمان/ }).click();
    await app.sheet.getByText('قبل از شروعِ برنامه بوده').click();
    await app.pick('دُنگی');
    await app.sheet.getByRole('button', { name: 'زمان: دیروز، قبل از شروع' }).waitFor();
    await app.pick('ثبت');
    await app.sheet.waitFor({ state: 'detached' });
    assert.equal(await app.pocket(), 19_400_000);
  },

  async backup({ open }) {
    // A phone that never lets a file be shared. After the second refusal in a row the file comes as a download.
    const phone = await open({ prepare: (page) => page.addInitScript(() => {
      window.asked = 0;
      navigator.canShare = () => true;
      navigator.share = async () => { window.asked++; throw new DOMException('refused', 'NotAllowedError'); };
    }) });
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
      if (app === phone) {
        await app.tap('بساز', true);
        await app.toast('گوشی قبول نکرد');
        assert.equal(await app.page.evaluate(() => window.asked % 2), 1);
      }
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
    await laptop.page.getByRole('heading', { name: 'رمزِ همان دستگاه' }).waitFor();
    assert.equal(await laptop.button('باز کن', true).isDisabled(), true, 'nothing is typed yet');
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

    // Nobody there for five minutes, with a sheet open: it locks and the sheet is gone, and what was typed with it.
    await page.locator('.nav .add').click();
    await app.type('4321');
    await page.clock.runFor(5 * 60_000 + 21_000);
    await page.getByLabel('رمز', { exact: true }).waitFor();
    assert.equal(await page.locator('.purse').count(), 0);
    await app.unlock();
    await page.locator('.purse').waitFor();
    assert.equal(await page.locator('dialog').count(), 0);
    assert.equal(await page.locator('.toast').count(), 0, 'something is offered that is not there any more');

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
    assert.equal(await page.evaluate(() => location.hash), '#/home');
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
    await page.waitForTimeout(300);
    assert.equal(await page.getByText('نسخه‌ی تازه آماده است.').count(), 0, 'the very first version is offered as a new one');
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
    cpSync(DIST, next, { recursive: true });
    writeFileSync(join(next, 'sw.js'), readFileSync(join(DIST, 'sw.js'), 'utf8').replace(/const VERSION = '[^']+'/, "const VERSION = 'next'"));
    writeFileSync(join(next, 'index.html'), readFileSync(join(DIST, 'index.html'), 'utf8').replace('<title>Jib</title>', '<title>Jib, new</title>'));
    const site = await own();
    const app = await open({ url: site.url });
    const { page } = app;
    await app.start();
    // Another device, on which nothing was begun yet. A file of the new version is refused there until it is updated.
    const other = await open({ url: site.url });
    for (const one of [app, other]) await one.page.evaluate(() => navigator.serviceWorker.ready);
    site.root = next;
    for (const one of [app, other]) await one.page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r.update()));
    const told = page.getByText('نسخه‌ی تازه آماده است.');
    await other.button('به‌روز کن').waitFor();
    await page.waitForTimeout(500);
    assert.equal(await told.count(), 0, 'the page moved away from under the finger');
    await app.go('spending');
    await told.waitFor();
    assert.equal(await page.title(), 'Jib', 'changed under the hands of the user');
    await other.tap('به‌روز کن');
    await other.page.waitForFunction(() => document.title === 'Jib, new');
    // Locked, it can be done as well.
    await page.reload();
    await page.getByLabel('رمز', { exact: true }).waitFor();
    assert.equal(await page.title(), 'Jib');
    await app.tap('به‌روز کن');
    await page.waitForFunction(() => document.title === 'Jib, new');
    await page.getByLabel('رمز', { exact: true }).waitFor();
    assert.equal(await page.title(), 'Jib, new');
    await app.unlock();
    await page.locator('.days').first().waitFor();
    await app.go('home');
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
    const app = await open({ userAgent: IPHONE });
    await app.page.getByText('Add to Home Screen').waitFor();
    await app.page.getByRole('heading', { name: 'جیب', exact: true }).waitFor();
    assert.equal(await app.button('شروع کن').count(), 0, 'data could be typed into Safari and be lost there');
    await app.tap('اول یک نمونه ببینم');
    await app.page.locator('.purse').waitFor();
    const manifest = await (await fetch(`${site.url}manifest.webmanifest`)).json();
    assert.equal(manifest.display, 'standalone');
    // Outside, under its picture, it is called by its English name; inside it is the pocket.
    assert.deepEqual([manifest.name, manifest.short_name, await app.page.title(), await app.page.locator('meta[name=apple-mobile-web-app-title]').getAttribute('content')], ['Jib', 'Jib', 'Jib', 'Jib']);
    for (const { src } of manifest.icons) assert.equal((await fetch(site.url + src)).status, 200);
    const shortcut = await open({ hash: '#/home?add' });
    await shortcut.start();
    await shortcut.sheet.getByText('چی شد؟').waitFor();
    // Asked for once, and not every time the app is unlocked.
    await shortcut.page.keyboard.press('Escape');
    await shortcut.sheet.waitFor({ state: 'detached' });
    await shortcut.page.reload();
    await shortcut.unlock();
    await shortcut.page.locator('.purse').waitFor();
    await shortcut.page.waitForTimeout(300);
    assert.equal(await shortcut.sheet.count(), 0);
  },

  /** Messages of a bank: shown once what is what, from then on they write themselves down. */
  async sms({ open }) {
    const app = await open();
    const { page } = app;
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    const copy = (...messages) => page.evaluate((t) => navigator.clipboard.writeText(t), messages.join('\n###'));
    const spot = (role) => app.sheet.locator(`.spot[data-role="${role}"]`);
    const fact = (n) => app.sheet.locator('.fact').nth(n);
    await app.start();
    assert.equal(await app.pocket(), 20_500_000);

    // A password is never shown, and what is no message of a bank is not asked about.
    await page.locator('.offer').getByRole('button', { name: 'وصل کن' }).click();
    await copy('رمز پویا: 834512\nمبلغ: 2,000,000');
    await app.pick('بچسبان');
    await app.toast('رمز بود');
    await copy('سلام، شب ساعت 20:30 می‌بینمت');
    await app.pick('بچسبان');
    await app.toast('پیدا نکردم');

    const bought = 'بانک نمونه\nخرید: 2,450,000\nحساب: 40015577\nمانده: 197,550,000\n1405/10/07-10:00';
    await copy(bought);
    await app.pick('بچسبان');
    await app.sheet.getByText('این پیامک را یادم بده').waitFor();
    assert.equal(await spot('amount').innerText(), '2,450,000');
    assert.equal(await spot('balance').innerText(), '197,550,000');
    assert.equal(await spot('mark').innerText(), '40015577');
    assert.match(await fact(0).innerText(), /۲۴۵٬۰۰۰/);
    // Which account it is, is never guessed when nothing says so.
    await app.pick('وصلش کن');
    await page.getByRole('alert').filter({ hasText: 'کدام حساب' }).waitFor();
    await app.pick('سامان');
    await app.pick('وصلش کن');
    await app.sheet.getByText('پیامک‌های سامان را می‌شناسم').waitFor();
    await app.pick('بعداً');
    await app.sheet.getByText('همین یکی مانده').waitFor();
    await app.pick('خوراکِ خانه');
    await app.sheet.waitFor({ state: 'detached' });
    assert.equal(await app.pocket(), 20_255_000);

    // The whole file once more, with three new ones and a password among them: only the new ones are written, and at once.
    const all = [bought, 'بانک نمونه\nبرداشت: 550,000\nحساب: 40015577\nمانده: 197,000,000\n1405/10/07-10:01', 'رمز پویا: \nمبلغ: 2,000,000',
      'بانک نمونه\nواریز: 3,000,000\nحساب: 40015577\nمانده: 200,000,000\n1405/10/07-10:02'];
    await copy('', ...all);
    await page.locator('.read-sms').click();
    await app.sheet.getByText('۲ مورد مانده').waitFor();
    await app.pick('رفت‌وآمد');
    await app.sheet.getByText('همین یکی مانده').waitFor();
    await app.pick('پدر و خانواده');
    await app.sheet.waitFor({ state: 'detached' });
    assert.equal(await app.pocket(), 20_500_000);
    await page.locator('.read-sms').click();
    await app.toast('از قبل نوشته شده');
    assert.equal(await app.pocket(), 20_500_000);
    assert.equal(await page.locator('.notice', { hasText: 'نمی‌خواند' }).count(), 0);

    // One that was thrown away does not come back.
    await app.go('spending');
    await page.locator('.row', { hasText: 'رفت‌وآمد' }).click();
    await app.pick('پاک کن');
    await app.go('home');
    await page.locator('.read-sms').click();
    await app.toast('از قبل نوشته شده');
    await app.tap('برگردان').catch(() => {});
    // Now the bank and the app do not agree, and one touch settles it.
    await page.locator('.notice', { hasText: 'موجودیِ سامان با پیامکِ بانک نمی‌خواند' }).click();
    await app.sheet.getByText('مانده بود').waitFor();
    assert.equal(await app.sheet.getByLabel('الان واقعاً چقدر', { exact: false }).first().inputValue(), '۲۰٬۰۰۰٬۰۰۰');
    await app.pick('ذخیره');
    await app.sheet.waitFor({ state: 'detached' });
    assert.equal(await app.pocket(), 20_500_000);
    await page.locator('.notice', { hasText: 'نمی‌خواند' }).waitFor({ state: 'detached' });

    // Another bank writes in a way that is guessed wrong. Two touches put it right, and the account is made on the way.
    const odd = 'مشتری گرامی، 3,000,000 از 7,500,000 ریال در 10/07 ساعت 10:03 جابه‌جا شد';
    await copy('', ...all, odd, 'تبلیغ: 9,000,000 ریال جایزه');
    await page.locator('.read-sms').click();
    await app.sheet.getByText('این پیامک را یادم بده').waitFor();
    assert.equal(await spot('amount').innerText(), '7,500,000');
    await app.sheet.locator('.spot', { hasText: '3,000,000' }).click();
    await app.sheet.getByText('این عدد کدام است؟').waitFor();
    await fact(0).click();
    assert.equal(await spot('amount').innerText(), '3,000,000');
    assert.match(await fact(0).innerText(), /۳۰۰٬۰۰۰/);
    await fact(1).click();
    await app.sheet.locator('.spot', { hasText: '7,500,000' }).click();
    assert.match(await fact(1).innerText(), /۷۵۰٬۰۰۰/);
    await app.pick('وصلش کن');
    await page.getByRole('alert').filter({ hasText: 'رفت یا آمد' }).waitFor();
    await app.pick('پول رفت');
    await app.pick('حسابِ تازه');
    await app.sheet.getByLabel('اسمِ حساب').fill('بانکِ دوم');
    await app.pick('وصلش کن');
    // The next unknown one is no concern of the pocket, and is never asked about again.
    await app.sheet.locator('.bubble', { hasText: 'جایزه' }).waitFor();
    await app.pick('لازم نیست');
    // What has just come is asked first, then what was left from before.
    await app.sheet.locator('.ask', { hasText: '۳۰۰٬۰۰۰' }).waitFor();
    await app.pick('لباس');
    await app.sheet.locator('.ask', { hasText: '۵۵٬۰۰۰' }).waitFor();
    await app.pick('متفرقه');
    await app.sheet.waitFor({ state: 'detached' });
    await app.go('accounts');
    // What the bank says is left tells what there was before.
    assert.match(await app.text('.card:has-text("بانکِ دوم")'), /۷۵۰٬۰۰۰/);
    await app.go('home');
    await copy(odd.replace('3,000,000', '1,000,000').replace('7,500,000', '6,500,000').replace('10:03', '10:04'), 'تبلیغ: 9,000,000 ریال جایزه');
    await page.locator('.read-sms').click();
    await app.sheet.locator('.ask', { hasText: '۱۰۰٬۰۰۰' }).waitFor();
    await app.pick('لباس');
    await app.sheet.waitFor({ state: 'detached' });
    assert.equal(await app.pocket(), 20_500_000 + 650_000);

    // All of it is still there after the app was closed, and the text of the messages is nowhere on the device.
    await page.reload();
    await app.unlock();
    await page.locator('.read-sms').waitFor();
    assert.equal(await app.pocket(), 21_150_000);

    // The wrong account was picked: one touch moves everything, another one takes that back.
    await app.go('settings');
    await page.locator('.item', { hasText: 'بانکِ دوم' }).getByRole('button', { name: 'تغییر' }).click();
    await app.sheet.getByText('۲ مورد').waitFor();
    await app.pick('سامان');
    await app.toast('رفت به حسابِ سامان');
    assert.equal(await page.locator('.item', { hasText: 'بانکِ دوم' }).count(), 0);
    await app.tap('برگردان');
    // The messages came cut apart, so the phone is set up, although nobody went through the steps.
    await page.getByText('راه افتاده', { exact: true }).waitFor();
    await page.locator('.item', { hasText: 'بانکِ دوم' }).getByRole('button', { name: 'تغییر' }).click();
    await app.pick('جدا کن');
    await app.toast('جدا شد');
    assert.equal(await page.locator('.item', { hasText: 'بانکِ دوم' }).count(), 0);
    await app.go('home');
    assert.equal(await app.pocket(), 21_150_000);
  },

  /** Setting up the phone, one step on each screen. The place is kept, because the user goes back and forth between two apps. */
  async guide({ open }) {
    const app = await open();
    const { page } = app;
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    const copied = () => page.evaluate(() => navigator.clipboard.readText());
    const copy = (text) => page.evaluate((t) => navigator.clipboard.writeText(t), text);
    await app.start();
    // This bank has a word of its own for what is left.
    const message = 'بانک نمونه\nخرید: 2,450,000\nحساب: 40015577\nموجودی: 197,550,000\n1405/10/07-10:00';
    await page.locator('.offer').getByRole('button', { name: 'وصل کن' }).click();
    await app.sheet.getByLabel('متنِ پیامک').fill(message);
    await app.pick('همین را بخوان');
    await app.pick('سامان');
    await app.pick('وصلش کن');
    await app.pick('راهش بینداز');

    const title = () => app.sheet.locator('h2').innerText();
    const [first] = [await title()];
    await app.pick('انجام شد، بعدی');
    assert.notEqual(await title(), first);
    const word = app.sheet.getByRole('button', { name: 'کپیِ موجودی:', exact: true });
    await word.click();
    await app.sheet.getByText('کپی شد').waitFor();
    assert.equal(await copied(), 'موجودی:');
    await app.pick('انجام شد، بعدی');
    const third = await title();

    // Closed, and the whole app started again: it goes on where it was.
    await page.keyboard.press('Escape');
    await app.sheet.waitFor({ state: 'detached' });
    await page.reload();
    await app.unlock();
    await page.locator('.notice', { hasText: 'نیمه‌کاره' }).click();
    assert.equal(await title(), third);
    await app.pick('انجام شد، بعدی');
    for (const text of ['Append to Text File', '###', 'jib.txt']) {
      await app.sheet.getByRole('button', { name: `کپیِ ${text}`, exact: true }).click();
      assert.equal(await copied(), text);
    }
    await app.pick('قبلی');
    assert.equal(await title(), third);
    for (let i = 0; i < 4; i++) await app.pick('انجام شد، بعدی');

    // The app itself looks whether the phone has done it right, and says which step to look at.
    const look = () => app.pick('اعلان آمد؛ نگاه کن');
    await copy(message);
    await look();
    await page.getByRole('alert').filter({ hasText: 'نبود' }).waitFor();
    await copy('موجودی: 1000');
    await look();
    await page.getByRole('alert').filter({ hasText: 'سه علامتِ' }).waitFor();
    await copy(`###${message}\n###موجودی: 1000\n###موجودی: ۱۰۰۰`);
    await look();
    await app.sheet.getByText('راه افتاد').waitFor();
    await app.pick('بعداً');
    await app.sheet.waitFor({ state: 'detached' });
    assert.equal(await page.locator('.notice', { hasText: 'نیمه‌کاره' }).count(), 0);
    // The message of the test is not asked about.
    await page.locator('.read-sms').click();
    await app.toast('از قبل نوشته شده');
    await app.go('settings');
    await page.getByText('راه افتاده', { exact: true }).waitFor();
    // Looking at it again does not make it unfinished.
    await page.locator('.item', { hasText: 'جمع شدنِ خودکار' }).getByRole('button', { name: 'ببین' }).click();
    assert.equal(await title(), first);
    await app.pick('انجام شد، بعدی');
    await page.keyboard.press('Escape');
    await app.sheet.waitFor({ state: 'detached' });

    // The same once more for the messages that name the shop. There the phone first takes the password out.
    const shops = page.locator('.item', { hasText: 'اسمِ فروشگاه' });
    await shops.getByRole('button', { name: 'راه بینداز' }).click();
    assert.equal(await title(), first);
    await app.pick('انجام شد، بعدی');
    await app.sheet.getByRole('button', { name: 'کپیِ رمز', exact: true }).click();
    assert.equal(await copied(), 'رمز');
    for (let i = 0; i < 2; i++) await app.pick('انجام شد، بعدی');
    for (const text of ['Replace Text', '\\d{5,}']) {
      await app.sheet.getByRole('button', { name: `کپیِ ${text}`, exact: true }).click();
      assert.equal(await copied(), text);
    }
    // What was copied does what it is for: the password goes, the amount stays.
    assert.equal('مبلغ 2,450,000\nرمز 834512'.replace(new RegExp(await copied(), 'g'), ''), 'مبلغ 2,450,000\nرمز ');
    for (let i = 0; i < 3; i++) await app.pick('انجام شد، بعدی');
    await copy('###موجودی: 1000');
    await look();
    await page.getByRole('alert').filter({ hasText: 'پیامِ اول' }).waitFor();
    await copy('###رمز 123456\n###موجودی: 1000');
    await look();
    await page.getByRole('alert').filter({ hasText: 'پاک نشده' }).waitFor();
    await copy('###رمز 123456\n###موجودی: 1000\n###رمز \n###موجودی: 1000');
    await look();
    await app.sheet.getByText('با اسمِ فروشگاهش می‌آید').waitFor();
    await app.pick('باشد');
    await shops.getByText('این هم راه افتاده').waitFor();
  },

  /** A message with a password comes just before its purchase and names the shop. */
  async shops({ open }) {
    const app = await open();
    const { page } = app;
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    const bought = (amount, left, time) => `بانک نمونه\nخرید: ${amount}-\nحساب: 40015577\nمانده: ${left}\n1405/10/07-${time}`;
    const code = (shop, amount, password = '') => `بانك نمونه\nخرید\n${shop}\nمبلغ ${amount}\nرمز ${password}`;
    const file = [];
    const arrive = async (...messages) => {
      file.push(...messages);
      await page.evaluate((t) => navigator.clipboard.writeText(t), file.map((m) => `###${m}\n`).join(''));
      await page.locator('.read-sms').click();
    };
    await app.start();
    file.push(bought('2,450,000', '197,550,000', '10:00'));
    await page.locator('.offer').getByRole('button', { name: 'وصل کن' }).click();
    await app.sheet.getByLabel('متنِ پیامک').fill(file[0]);
    await app.pick('همین را بخوان');
    await app.pick('سامان');
    await app.pick('وصلش کن');
    await app.pick('بعداً');
    await app.pick('خوراکِ خانه');
    await app.sheet.waitFor({ state: 'detached' });

    // The first time from this shop: it is asked by name. The phone has written the password down as well, and that is told.
    await arrive(code('كافه آفتاب', '550,000', '7654321'), bought('550,000', '197,000,000', '10:01'));
    await app.sheet.locator('.ask strong', { hasText: 'کافه آفتاب' }).waitFor();
    await app.sheet.getByText('خودم همان‌جا می‌گذارم').waitFor();
    await app.pick('شام و کافه');
    await app.sheet.waitFor({ state: 'detached' });
    const leak = page.locator('.notice', { hasText: 'خودِ رمزها' });
    await leak.click();
    await app.sheet.getByText('خودِ رمز را پاک کند').waitFor();
    await page.keyboard.press('Escape');
    await app.sheet.waitFor({ state: 'detached' });

    // From then on nothing is asked: the shop goes where it went before. The phone does it right now, so the notice is gone.
    await arrive(code('كافه آفتاب', '500,000'), bought('500,000', '196,500,000', '10:02'));
    await app.toast('شام و کافه ثبت شد');
    assert.equal(await app.sheet.count(), 0);
    assert.equal(await leak.count(), 0);
    assert.equal(await app.pocket(), 20_500_000 - 350_000);
    await app.go('spending');
    assert.equal(await page.locator('.row', { hasText: 'کافه آفتاب' }).filter({ hasText: 'شام و کافه' }).count(), 2);

    // Once it was something else: from now on this shop is asked about again.
    await page.locator('.row', { hasText: 'کافه آفتاب' }).first().click();
    await app.pick('هدیه');
    await app.pick('ذخیره');
    await app.sheet.waitFor({ state: 'detached' });
    await app.go('home');
    await arrive(code('كافه آفتاب', '400,000'), bought('400,000', '196,100,000', '10:03'));
    await app.sheet.locator('.ask strong', { hasText: 'کافه آفتاب' }).waitFor();
    assert.equal(await app.sheet.getByText('خودم همان‌جا می‌گذارم').count(), 0);
    await app.pick('شام و کافه');
    await app.sheet.waitFor({ state: 'detached' });

    await app.go('settings');
    await page.locator('.item', { hasText: 'اسمِ فروشگاه' }).getByText('این هم راه افتاده').waitFor();
  },

  /** Where the money went: the biggest by name, the others behind one touch, and a sum that runs up when it is first seen. */
  async where({ open }) {
    const app = await open();
    const { page } = app;
    await app.tap('اول یک نمونه ببینم');
    const card = page.locator('.glow');
    const sum = card.locator('.glow-sum p').first();
    const full = await sum.getAttribute('aria-label');
    assert.equal(await card.getAttribute('data-waiting'), 'true', 'the card does not wait until it is seen');
    assert.match(await sum.innerText(), /^۰/);
    await card.locator('.pane').scrollIntoViewIfNeeded();
    await page.waitForFunction((text) => document.querySelector('.glow-sum p').innerText.replace(/\s+/g, ' ') === text, full);
    assert.equal(await card.getAttribute('data-waiting'), null);

    assert.equal(await card.locator('.share').count(), 4);
    const names = async () => (await card.locator('.share-name > span').allInnerTexts()).map((t) => t.trim());
    const first = await names();
    await card.locator('.others').click();
    const everyone = await names();
    assert.deepEqual(everyone.slice(0, 4), first, 'the first ones change their place');
    assert.ok(everyone.length > 5 && new Set(everyone).size === everyone.length, `the names are ${everyone}`);
    // Every one of them is a category of the budget, or what has no name yet.
    await app.go('budget');
    const pockets = await page.locator('.rings').innerText();
    assert.deepEqual(everyone.filter((n) => n !== 'بی‌اسم' && !pockets.includes(n)), []);

    // Coming back it stands there at once, without the show, and folded again.
    await app.go('home');
    assert.equal(await card.getAttribute('data-waiting'), null);
    assert.equal((await sum.innerText()).replace(/\s+/g, ' '), full);
    assert.equal(await card.locator('.others').getAttribute('aria-expanded'), 'false');
    await card.locator('.others').click();
    await card.locator('.share', { hasText: 'بی‌اسم' }).click();
    await app.sheet.waitFor();
    await page.keyboard.press('Escape');
    await page.locator('dialog').waitFor({ state: 'detached' });
    await card.locator('.share').first().click();
    await page.waitForFunction(() => location.hash.startsWith('#/spending?c='));

    // The pane lies inside the card, with the same room below it as beside it.
    await Promise.all([360, 390, 768, 1366].map(async (width) => {
      const other = await open({ width });
      await other.tap('اول یک نمونه ببینم');
      await other.page.locator('.glow').waitFor();
      const room = await other.page.evaluate(() => {
        const [card, pane] = ['.glow', '.pane'].map((c) => document.querySelector(c).getBoundingClientRect());
        return [pane.left - card.left, card.right - pane.right, card.bottom - pane.bottom, pane.top - card.top].map(Math.round);
      });
      assert.equal(room[0], room[2], `at ${width} the pane has ${room} around it`);
      assert.ok(Math.min(...room) >= 8, `at ${width} the pane has ${room} around it`);
    }));
  },

  /** Something that went wrong, or an idea, is written down with pictures wherever the user is, and goes out as one file. */
  async notes({ open }) {
    const keep = (page) => page.addInitScript(() => {
      navigator.canShare = () => true;
      window.given = [];
      navigator.share = async ({ files: [file] }) => {
        const no = window.refuse;
        window.refuse = undefined;
        if (no) throw new DOMException('refused', no);
        window.given.push({ name: file.name, bytes: [...new Uint8Array(await file.arrayBuffer())] });
      };
    });
    const app = await open({ prepare: keep });
    const { page } = app;
    const group = page.locator('.group', { hasText: 'مشکل‌ها و ایده‌ها' });
    const fresh = group.locator('.row:not(details .row)');
    const note = page.locator('dialog.over:not([data-leaving])');
    /** The file as it is shared. */
    const take = async (name) => {
      const button = group.getByRole('button', { name, exact: true });
      const before = await page.evaluate(() => window.given.length);
      await button.click();
      await page.waitForFunction((n) => window.given.length > n, before);
      const { name: called, bytes } = await page.evaluate(() => window.given.at(-1));
      return { name: called, text: Buffer.from(bytes).toString('latin1') };
    };
    const onDisk = () => page.evaluate(() => new Promise((done) => {
      const request = indexedDB.open('jib-notes');
      request.onsuccess = () => {
        const t = request.result.transaction(['rows', 'local']);
        const all = ['rows', 'local'].map((name) => t.objectStore(name).getAll());
        t.oncomplete = () => {
          request.result.close();
          done(all.flatMap((r) => r.result).map((bytes) => [bytes[0], new TextDecoder().decode(bytes)]));
        };
      };
    }));

    // From the middle of something else: what was typed there is still there afterwards.
    await app.tap('اول یک نمونه ببینم');
    await page.locator('.purse').waitFor();
    const picture = await pictureFrom(page);
    await page.locator('.nav .add').click();
    await app.type('7654321');
    await app.sheet.locator('.info').click();
    await page.locator('.about').getByRole('button', { name: 'مشکلی دیدی یا ایده‌ای داری؟' }).click();
    await note.waitFor();
    await page.locator('.about').waitFor({ state: 'detached' });
    assert.match(await note.innerText(), /ثبتِ خرج و درآمد/);
    await note.getByRole('button', { name: 'ثبت', exact: true }).click();
    await note.getByText('چند کلمه بنویس یا یک عکس بگذار.').waitFor();
    await app.type('the screen jumped');
    await note.getByLabel('عکس بگذار').setInputFiles([picture, { ...picture, name: 'IMG_0002.PNG' }]);
    await note.locator('.shot').nth(1).waitFor();
    await page.waitForTimeout(600);
    await note.getByRole('button', { name: 'برداشتنِ عکسِ ۲' }).click();
    assert.equal(await note.locator('.shot').count(), 1);
    // Closed by mistake, with its words and its picture; the sheet below is not touched by that.
    await page.keyboard.press('Escape');
    await note.waitFor({ state: 'detached' });
    assert.equal(await app.sheet.count(), 1);
    await page.locator('.toast', { hasText: 'ثبت نشد' }).getByRole('button', { name: 'برگردان' }).click();
    await note.waitFor();
    assert.equal(await note.getByRole('textbox').inputValue(), 'the screen jumped');
    assert.equal(await note.locator('.shot').count(), 1);
    await page.waitForTimeout(500);
    await note.getByRole('button', { name: 'ثبت', exact: true }).click();
    await note.waitFor({ state: 'detached' });
    await app.toast('ثبت شد');
    assert.equal(number(await app.sheet.getByLabel('مبلغ، به تومان').inputValue()), 7_654_321);

    // Escape, and going back where there is a button for it, close what lies on top and nothing else.
    for (const leave of [() => page.keyboard.press('Escape'), () => page.goBack()]) {
      await app.sheet.locator('.info').click();
      await page.locator('.about button').click();
      await note.waitFor();
      await leave();
      await note.waitFor({ state: 'detached' });
      assert.equal(await app.sheet.count(), 1);
    }
    await page.goBack();
    await app.sheet.waitFor({ state: 'detached' });
    assert.equal(await page.locator('.purse').count(), 1, 'going back left the page');

    // The settings know both, and the file has them with their pictures. A phone that wants another tap gets one.
    await app.go('settings');
    await group.getByRole('button', { name: 'بنویس', exact: true }).click();
    await note.getByRole('button', { name: 'ایده', exact: true }).click();
    await note.getByRole('textbox').fill('یک نمودار هم باشد');
    await note.getByRole('button', { name: 'ثبت', exact: true }).click();
    await fresh.nth(1).waitFor();
    assert.deepEqual(await fresh.locator('b').allInnerTexts(), ['یک نمودار هم باشد', 'the screen jumped']);
    assert.match(await fresh.nth(1).innerText(), /ثبتِ خرج و درآمد.*۱ عکس/s);
    await page.evaluate(() => { window.refuse = 'AbortError'; });
    await group.getByRole('button', { name: 'بگیر', exact: true }).click();
    await page.waitForFunction(() => window.refuse === undefined);
    await page.waitForTimeout(200);
    assert.equal(await fresh.count(), 2, 'a file that was turned down counts as given');
    await page.evaluate(() => { window.refuse = 'NotAllowedError'; });
    await group.getByRole('button', { name: 'بگیر', exact: true }).click();
    const file = await take('آماده است؛ بگیر');
    assert.match(file.name, /^Jib-1405-10-07-\d{4}\.pdf$/);
    assert.ok(file.text.startsWith('%PDF-'));
    assert.ok(file.text.split('/Subtype /Image').length > 2, 'the page with the words, and the picture');
    const { notes } = JSON.parse(Buffer.from(/\/EmbeddedFile .*?stream\n(.*?)\nendstream/s.exec(file.text)[1], 'latin1').toString('utf8'));
    assert.deepEqual(notes.map((n) => [n.kind, n.text, n.place ?? null, n.pictures]), [['problem', 'the screen jumped', 'entry', 1], ['idea', 'یک نمودار هم باشد', null, 0]]);
    const trail = notes[0].facts.trail.join('\n');
    assert.match(trail, /page home[\s\S]*tap [^\n]*add[\s\S]*sheet entry[\s\S]*tap [^\n]*info/);
    for (const secret of [/7654321|7,654,321/, /[آ-ی۰-۹]/]) assert.doesNotMatch(trail, secret, 'the trail tells too much');
    await app.toast('فایل را گرفتی');
    assert.equal(await fresh.count(), 0);
    await group.getByText('قبلاً گرفته‌ای').click();
    assert.equal(await group.locator('details .row').count(), 2);
    // A file that waits for its tap belongs to the button it was made with, and to no other.
    await group.getByRole('button', { name: 'بنویس', exact: true }).click();
    await note.getByRole('textbox').fill('a third one');
    await note.getByRole('button', { name: 'ثبت', exact: true }).click();
    await fresh.waitFor();
    await page.evaluate(() => { window.refuse = 'NotAllowedError'; });
    await group.getByRole('button', { name: 'بگیر', exact: true }).click();
    await group.getByRole('button', { name: 'آماده است؛ بگیر' }).waitFor();
    const again = await take('این‌ها را دوباره بگیر');
    assert.ok(again.text.includes('the screen jumped') && !again.text.includes('a third one'), 'the wrong file went out');
    await fresh.click();
    await note.getByRole('button', { name: 'پاک کن', exact: true }).click();
    await note.waitFor({ state: 'detached' });

    // Once the app is really used they are locked like everything else, and are still there the next time.
    assert.ok((await onDisk()).some(([, text]) => text.includes('the screen jumped')));
    await app.tap('با عددهای خودم شروع کن');
    await app.start();
    await page.clock.runFor(4_000);
    await app.go('settings');
    await group.getByText('قبلاً گرفته‌ای').click();
    await group.locator('.row', { hasText: 'the screen jumped' }).click();
    await note.locator('.shot').waitFor();
    assert.deepEqual((await onDisk()).map(([how]) => how), [1, 1, 1]);
    assert.ok(!(await onDisk()).some(([, text]) => /screen jumped|JFIF|نمودار/.test(text)), 'a note lies open on the disk');

    // Changed, it is a new one again. Thrown away, it can be brought back for a moment, with its picture.
    await note.getByRole('textbox').fill('it jumped twice');
    await note.getByRole('button', { name: 'ذخیره', exact: true }).click();
    await fresh.filter({ hasText: 'it jumped twice' }).click();
    await note.getByRole('button', { name: 'پاک کن', exact: true }).click();
    await app.toast('پاک شد');
    assert.equal(await fresh.count(), 0);
    await app.tap('برگردان');
    await fresh.filter({ hasText: 'it jumped twice' }).click();
    await note.locator('.shot').waitFor();
    await page.keyboard.press('Escape');
    await note.waitFor({ state: 'detached' });

    await page.reload();
    await app.unlock();
    await fresh.filter({ hasText: 'it jumped twice' }).waitFor();
    await page.locator('.item', { hasText: 'پاک کردنِ همه‌چیز' }).getByRole('button').click();
    await app.sheet.getByRole('textbox').fill('پاک کن');
    await app.pick('همه را پاک کن');
    await page.getByRole('button', { name: 'شروع کن' }).waitFor();
    assert.deepEqual(await onDisk(), []);
  },

  /** Beside every heading and in every sheet there is a small "i", and its bubble says what that part is for. */
  async info({ open }) {
    const app = await open();
    const { page } = app;
    const bubble = page.locator('.about');
    const seen = new Set();
    /** Headings that say it all: a day, what is left after a filter, a result, and the one number of a page. */
    const missing = () => page.evaluate(() => {
      const sheet = document.querySelector('dialog[open]:not([data-leaving])');
      if (sheet) return sheet.querySelector('.info') ? [] : [sheet.querySelector('h2').textContent];
      return [...document.querySelectorAll('.main-area :is(h1, h2)')].filter((h) => !h.closest('.days, .only, .all-even, .glow-sum') && h.textContent !== 'تنظیمات' && !h.nextElementSibling?.matches('.info')).map((h) => h.textContent);
    });
    /** Opens every one that is there. It lies in sight, is easy to read, and the next tap does nothing but take it away. */
    const each = async (where) => {
      await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect.getTiming().iterations === Infinity || a.effect.getComputedTiming().endTime > 3000));
      assert.deepEqual(await missing(), [], `${where}: headings without an "i"`);
      const inSheet = await app.sheet.count();
      const all = (inSheet ? app.sheet : page.locator('.main-area')).locator('.info');
      const count = await all.count();
      assert.ok(count > 0, `${where} has none`);
      for (let n = 0; n < count; n++) {
        const info = all.nth(n);
        await info.scrollIntoViewIfNeeded();
        await info.click();
        await bubble.waitFor();
        assert.equal(await info.getAttribute('aria-expanded'), 'true');
        await page.waitForTimeout(350);
        const [box, view] = [await bubble.locator('.about-in').boundingBox(), await page.evaluate(() => [document.documentElement.clientWidth, innerHeight])];
        const name = await info.getAttribute('aria-label');
        assert.ok(box.x >= 8 && box.x + box.width <= view[0] * zoom - 8 && box.y >= 8 && box.y + box.height <= view[1] * zoom - 8, `${where}, ${name}: the bubble is at ${JSON.stringify(box)} in ${view}`);
        assert.deepEqual(await page.evaluate(audit), [], `${where}, ${name}`);
        seen.add(name);
        // On a button that the bubble does not lie over. It must not be pressed by this.
        const others = await (inSheet ? app.sheet.locator('.round, .main, .tile, .chip, .plain') : page.locator('.nav :is(.add, .tab), .main-area button')).all();
        const spots = (await Promise.all(others.map((o) => o.boundingBox()))).filter(Boolean).map((o) => [o.x + o.width / 2, o.y + o.height / 2]);
        const spot = spots.find(([x, y]) => y > 0 && y < view[1] * zoom && (x < box.x || x > box.x + box.width || y < box.y || y > box.y + box.height));
        assert.ok(spot, `${where}, ${name}: the bubble covers everything`);
        await page.mouse.click(...spot);
        await bubble.waitFor({ state: 'detached' });
        assert.equal(await app.sheet.count(), inSheet, `${where}, ${name}: the tap went through`);
        assert.equal(await info.getAttribute('aria-expanded'), 'false');
      }
      // The last tap took the bubble away, and what lies there is not tapped in the same moment.
      await page.waitForTimeout(380);
    };
    const leave = async () => { await page.keyboard.press('Escape'); await app.sheet.waitFor({ state: 'detached' }); };

    await app.tap('اول یک نمونه ببینم');
    await page.locator('.purse').waitFor();
    await page.waitForTimeout(1_200);
    for (const place of ['home', 'spending', 'budget', 'accounts', 'settings']) {
      await app.go(place);
      await page.waitForTimeout(150);
      await each(place);
    }
    await app.go('home');
    await page.locator('.block', { hasText: 'دُنگی' }).locator('.row').first().click();
    await page.locator('.group-head').waitFor();
    await each('group');
    await page.locator('.nav .add').click();
    await each('a shared cost');
    await app.pick('صاف کردیم');
    await each('money given back');
    await leave();
    await app.button('تغییرِ اسم و آدم‌ها').click();
    await each('the people of a group');
    await leave();

    // While an amount is typed: the field keeps the focus, and with it the phone its keyboard.
    await app.go('home');
    await page.locator('.nav .add').click();
    await app.type('12');
    await app.sheet.locator('.info').click();
    await bubble.waitFor();
    await app.type('000');
    await page.keyboard.press('Escape');
    await bubble.waitFor({ state: 'detached' });
    assert.equal(number(await app.sheet.getByLabel('مبلغ، به تومان').inputValue()), 12_000);
    assert.equal(await app.sheet.count(), 1, 'the first Escape only closes the bubble');
    await each('entry');
    await leave();
    await page.locator('.home-b .row').first().click();
    await each('an old item');
    await leave();
    await app.tap('اسم بگذار');
    await each('naming');
    await leave();

    await app.go('budget');
    await page.locator('.ring-cell').first().click();
    await each('a category');
    await leave();
    await app.tap('پیشنهاد از روی خرجِ');
    await each('limits');
    await leave();
    await app.go('accounts');
    await page.locator('.card').first().click();
    await each('an account');
    await leave();
    await app.button('حسابِ تازه').click();
    await each('a new account');
    await leave();

    await app.go('home');
    await page.locator('.offer').getByRole('button', { name: 'وصل کن', exact: true }).click();
    await each('a message, pasting');
    await app.sheet.getByLabel('متنِ پیامک').fill('بانک نمونه\nبرداشت: 12,450,000\nحساب: 1002003004005\nمانده: 1,238,610,000\nپیگیری: 77\n1405/10/07-09:42');
    await app.pick('همین را بخوان');
    await app.sheet.locator('.facts').waitFor();
    await each('a message');
    await app.pick('کارتِ خرید');
    await app.pick('وصلش کن');
    await app.pick('راهش بینداز');
    await app.sheet.locator('.so-far').waitFor();
    await each('setting up the phone');
    await leave();
    await each('home, connected');
    await app.go('settings');
    await app.tap('تغییر');
    await each('what is connected');
    await leave();

    // With numbers of one's own there are more settings.
    const own = await app.another();
    await own.start();
    await own.go('settings');
    await own.page.getByText('درباره').waitFor();
    assert.equal(await own.page.locator('.group > header').count(), await own.page.locator('.group > header .info').count());
    await own.page.locator('.item', { hasText: 'راهِ برگشت ندارد' }).getByRole('button').click();
    assert.equal(await own.sheet.locator('.info').count(), 1);
    await own.page.keyboard.press('Escape');
    await own.sheet.waitFor({ state: 'detached' });
    await own.page.locator('.item', { hasText: 'پاک کردنِ همه‌چیز' }).getByRole('button').click();
    assert.equal(await own.sheet.locator('.info').count(), 1);
    assert.ok(seen.size >= 24, `only ${seen.size} different ones`);
  },

  /** Every page at every size: nothing sticks out, text is readable, targets are big enough for a finger. */
  async looks({ open }) {
    const pages = ['home', 'spending', 'spending?k=in', 'budget', 'accounts', 'settings'];
    const sizes = [[360, 740], [375, 667], [390, 844], [844, 390], [768, 1024], [900, 700], [1440, 900]].filter(([width]) => !WIDTHS.length || WIDTHS.includes(width));
    await Promise.all(sizes.map(async ([width, height]) => {
      const app = await open({ width, height });
      const { page } = app;
      /** Everything before the app opens, on a page of its own. */
      const gate = async () => {
        const at = async (where) => {
          await page.waitForTimeout(1_500);
          assert.deepEqual(await page.evaluate(audit), [], `${where} at ${width}`);
        };
        await at('the first page');
        await app.tap('شروع کن');
        await at('a passcode');
        await page.getByLabel('رمز', { exact: true }).fill(PASS);
        await page.getByLabel('تکرارِ رمز').fill(PASS);
        await app.tap('بعدی');
        await page.locator('.banks').getByRole('button', { name: 'سامان', exact: true }).click();
        await at('the accounts');
        await app.tap('تمام', true);
        await app.leaveFace();
        await page.reload();
        await page.getByLabel('رمز', { exact: true }).waitFor();
        await at('the lock');
        await app.unlock();
        await page.locator('.purse').waitFor();
        await app.go('settings');
        await at('settings with own numbers');
      };
      if ([768, 900].includes(width)) return shown(app, width);
      await gate();
      return shown(await open({ width, height }), width);
    }));
    async function shown(app, width) {
      const { page } = app;
      await app.tap('اول یک نمونه ببینم');
      await page.locator('.purse').waitFor();
      // Measured at rest: on its way in, a sheet is smaller than it is.
      const settled = () => page.evaluate(() => Promise.all([...document.querySelectorAll('dialog[open]')].at(-1).getAnimations({ subtree: true }).filter((a) => a.effect.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))).then(() => {}));
      const check = async (where) => {
        await page.waitForFunction(() => !document.querySelector('dialog[open][data-leaving]'));
        // What was just closed is still offered, right above the page.
        if (await page.locator('.toast').count()) {
          await page.clock.runFor(8_000);
          await page.locator('.toast').waitFor({ state: 'detached' });
        }
        const found = await page.evaluate(audit);
        assert.deepEqual(found, [], `${where} at ${width}`);
      };
      for (const p of pages) {
        await app.go(p);
        await page.waitForTimeout(80);
        await check(p);
        if (width >= 900) {
          const heights = await page.locator('.tab').evaluateAll((all) => all.map((t) => t.offsetHeight));
          assert.ok(heights.every((h) => h >= 40 && h <= 56), `${p} at ${width}: the tabs beside the page are ${heights}px high`);
        }
        // The name of the open tab does not touch the edge of the drop it lies on, and the drop lies exactly under its tab.
        if (width >= 900 || p === 'settings') continue;
        const [room, off] = await page.evaluate(async () => {
          const drop = document.querySelector('.nav > .here');
          await Promise.all(drop.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => {})));
          const tab = document.querySelector('.tab[aria-current]');
          const [d, t, name] = [drop, tab, tab.lastElementChild].map((e) => e.getBoundingClientRect());
          return [Math.min(name.left - d.left, d.right - name.right), Math.abs(d.left - t.left) + Math.abs(d.right - t.right)];
        });
        assert.ok(room >= 13, `${p} at ${width}: the name has ${room.toFixed(1)}px beside it`);
        assert.ok(off < 1, `${p} at ${width}: the drop lies ${off}px beside its tab`);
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
      await app.pick('فعلاً رد شو');
      await app.sheet.locator('.ask strong').waitFor();
      await settled();
      await check('naming, from a shop');
      await page.keyboard.press('Escape');

      await page.locator('.block', { hasText: 'دُنگی' }).locator('.row').first().click();
      await page.locator('.group-head').waitFor();
      await page.waitForTimeout(80);
      await check('a group');
      await page.locator('.nav .add').click();
      await settled();
      await check('a shared cost');
      await app.type('480000');
      await app.pick('چند نفر دادند');
      await app.pick('سهم‌ها فرق دارد');
      await settled();
      await check('a shared cost, with own amounts');
      await app.pick('صاف کردیم');
      await settled();
      await check('money given back');
      await page.keyboard.press('Escape');
      await app.button('تغییرِ اسم و آدم‌ها').click();
      await settled();
      await check('the people of a group');
      await page.keyboard.press('Escape');
      await app.go('home');
      await page.locator('.purse').waitFor();

      await page.locator('.offer').getByRole('button', { name: 'وصل کن' }).click();
      await settled();
      await check('a message, pasting');
      await app.sheet.getByLabel('متنِ پیامک').fill('بانک نمونه\nبرداشت: 12,450,000\nحساب: 1002003004005\nمانده: 1,238,610,000\nپیگیری: 77\n1405/10/07-09:42');
      await app.pick('همین را بخوان');
      await app.sheet.locator('.facts').waitFor();
      await settled();
      await check('a message');
      await app.sheet.locator('.spot').last().click();
      await app.pick('حسابِ تازه');
      await app.pick('وصلش کن');
      await settled();
      await check('a message, with something missing');
      await app.pick('کارتِ خرید');
      await app.pick('وصلش کن');
      await app.sheet.getByText('را می‌شناسم').waitFor();
      await settled();
      await check('a message, connected');
      const steps = async (what) => {
        for (let step = 1; ; step++) {
          await settled();
          await check(`${what}, step ${step}`);
          const next = app.sheet.getByRole('button', { name: 'انجام شد، بعدی' });
          if (!(await next.count())) return;
          await next.click();
        }
      };
      await app.pick('راهش بینداز');
      await steps('the phone');
      // Not the clipboard itself: all sizes run at the same time, and there is only one.
      await page.evaluate(() => Object.defineProperty(navigator.clipboard, 'readText', { value: async () => '###مانده: 1000' }));
      await app.pick('اعلان آمد؛ نگاه کن');
      await app.sheet.getByText('راه افتاد').waitFor();
      await settled();
      await check('the phone works');
      await app.pick('این را هم راه بینداز');
      await steps('the phone, for the shops');
      await page.keyboard.press('Escape');
      await app.sheet.waitFor({ state: 'detached' });
      await check('home, connected');
      await page.locator('.notice', { hasText: 'نمی‌خواند' }).click();
      await settled();
      await check('account, told by the bank');
      await page.keyboard.press('Escape');
      await app.go('settings');
      await check('settings, connected');
      await app.tap('تغییر');
      await settled();
      await check('what is connected');
      await page.keyboard.press('Escape');

      await app.tap('بنویس', true);
      await settled();
      await check('a note');
      const picture = await pictureFrom(page);
      await app.sheet.getByRole('textbox').fill(`${'صفحه وسطِ راه پرید. '.repeat(30)}\n${'x'.repeat(90)}`);
      await app.sheet.getByLabel('عکس بگذار').setInputFiles(Array(8).fill(picture));
      await app.sheet.locator('.shot').nth(7).waitFor();
      await settled();
      await check('a note, with pictures');
      await app.pick('ثبت');
      await app.sheet.waitFor({ state: 'detached' });
      await page.locator('.toast').waitFor({ state: 'detached' });
      await page.getByText('فایل را کجا بگذارم؟').click();
      await check('settings, with a note');
      await page.locator('.told-as').click();
      await settled();
      await check('an old note');
    }
  },
};

/** Runs inside the page. */
function audit() {
  const found = [];
  const root = document.documentElement;
  if (root.scrollWidth > root.clientWidth) found.push(`scrolls sideways by ${root.scrollWidth - root.clientWidth}px`);
  // The one on top, when there are two.
  const scope = [...document.querySelectorAll('dialog[open]')].at(-1) ?? document.body;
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
      // On the card with the lights every word has to be easy to read over the darkest of them.
      if (e.matches('.glow')) {
        const lights = [...e.querySelectorAll('.lights i')].map((i) => parse(getComputedStyle(i).getPropertyValue('--v')));
        layers.push(lights.sort((x, y) => light(x) - light(y))[0]);
        break;
      }
      const c = parse(getComputedStyle(e).backgroundColor);
      layers.push(c);
      // The drop of coloured glass under the open tab, where it is clearest.
      if (e.matches('.tab[aria-current]')) layers.push(parse(`color-mix(in oklab, ${getComputedStyle(e).getPropertyValue('--v')} 24%, transparent)`), { r: 255, g: 255, b: 255, a: 0.62 });
      if (c.a === 1) break;
      // Glass lies over whatever is below it; the pocket is the darkest thing there.
      if (e.matches('.nav, dialog, .toast')) { layers.push({ r: 47, g: 102, b: 174, a: 1 }); break; }
    }
    const mix = (top, below) => Object.fromEntries(['r', 'g', 'b'].map((k) => [k, top[k] * top.a + below[k] * (1 - top.a)]));
    return layers.reduceRight((below, top) => mix(top, below), parse(getComputedStyle(root).backgroundColor));
  };
  const visible = (el) => {
    const b = el.getBoundingClientRect();
    return b.width > 1 && b.height > 1 && getComputedStyle(el).visibility === 'visible' && el.checkVisibility();
  };
  for (const el of scope.querySelectorAll('*')) {
    if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) || !visible(el) || el.closest(':disabled, .away')) continue;
    const [a, b] = [light(parse(getComputedStyle(el).color)), light(under(el))].sort((x, y) => y - x);
    const ratio = (a + 0.05) / (b + 0.05);
    const style = getComputedStyle(el);
    const size = parseFloat(style.fontSize);
    const large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
    if (ratio < (large ? 3 : 4.5)) found.push(`contrast ${ratio.toFixed(2)}: ${el.textContent.trim().slice(0, 30)}`);
    // The letters of a word are joined. Safari pulls them over each other, or apart; the other browsers do not.
    if (parseFloat(style.letterSpacing) && /[آ-ی]{2}/.test(el.textContent)) found.push(`letters out of place: ${el.textContent.trim().slice(0, 30)}`);
    if (size < 11.5) found.push(`tiny text ${size}px: ${el.textContent.trim().slice(0, 30)}`);
    if (el.scrollWidth > el.clientWidth + 1 && style.overflow === 'hidden' && style.textOverflow !== 'ellipsis') found.push(`cut: ${el.textContent.trim().slice(0, 30)}`);
  }
  // Inside a field some engines place each word alone, by its last sign, and a vowel sign there lifts the whole word off the line.
  for (const el of scope.querySelectorAll('input, textarea')) if (/[\u064b-\u065f]/.test(el.placeholder)) found.push(`a vowel sign in a hint: ${el.placeholder.slice(0, 40)}`);
  const inView = scope.querySelector('.sheet-body') ?? root;
  // What scrolls is only seen down to the bar, or to the buttons at the end of a sheet, which stand on the keyboard.
  const end = scope.querySelector('.sheet-foot') ?? (inView === root && innerWidth < 900 && document.querySelector('.nav'));
  const from = inView === root ? 0 : inView.getBoundingClientRect().top;
  const { left, right } = scope.getBoundingClientRect();
  /** A mouse needs less than a finger. */
  const least = innerWidth >= 900 && innerHeight >= 480 ? 39 : 43;
  // The tabs answer a little above the bar, too.
  const to = Math.min(innerHeight, end ? end.getBoundingClientRect().top - (inView === root ? 5 : 0) : innerHeight);
  for (const el of scope.querySelectorAll('button, a[href], input, select, summary')) {
    if (!visible(el) || el.closest('.away')) continue;
    const box = (el.closest('label') ?? el).getBoundingClientRect();
    // Nothing may lie over it, not even something that cannot be seen: such a place does not answer to a finger. The cards of the wallet stand one
    // before the other, the line of the amount is as wide as the sheet and has an "i" at its end, a passcode has its eye there, and a bubble lies over everything.
    if (!el.closest('.card, .amount') && !document.querySelector('.about')) {
      const mine = el.closest('label') ?? el;
      for (const [x, y] of [[0.5, 0.5], [0.12, 0.5], [0.88, 0.5], [0.5, 0.12], [0.5, 0.88]]) {
        const [px, py] = [box.left + box.width * x, box.top + box.height * y];
        if (px < Math.max(0, left) || px >= Math.min(right, root.clientWidth) || (inView.contains(el) && !el.closest('.nav, .toast') && (py < from + 1 || py >= to - 1)) || py >= innerHeight || py < 0) continue;
        const hit = document.elementFromPoint(px, py);
        if (hit && !mine.contains(hit) && !hit.contains(mine) && !(el.matches('.secret input') && hit.closest('.secret .round'))) found.push(`covered at ${Math.round(px)},${Math.round(py)} by ${hit.className.baseVal ?? hit.className}: ${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 30) || el.tagName}`);
      }
    }
    // A finger needs 44 pixels. They may reach beyond what is drawn, but nothing else may take them.
    const [cx, cy] = [box.left + box.width / 2, box.top + box.height / 2];
    const own = !inView.contains(el) || Boolean(el.closest('.nav, .toast'));
    const inside = cx >= Math.max(0, left) + 22 && cx <= Math.min(right, root.clientWidth) - 22 && cy >= (own ? 0 : from) + 22 && cy <= (own ? innerHeight : to) - 22;
    if (inside && !el.closest('.card, .amount') && !document.querySelector('.about')) {
      const mine = el.closest('label') ?? el;
      const reach = (x, y) => { let n = 0; while (n < 30 && mine.contains(document.elementFromPoint(cx + x * (n + 1), cy + y * (n + 1)))) n++; return n; };
      const [wide, high] = [reach(-1, 0) + reach(1, 0) + 1, reach(0, -1) + reach(0, 1) + 1];
      if (wide < least || high < least) found.push(`small target ${wide}x${high}: ${(el.getAttribute('aria-label') ?? el.textContent).trim().slice(0, 30)}`);
    }
    if (!(el.getAttribute('aria-label') ?? el.closest('label')?.textContent ?? el.textContent).trim()) found.push(`no name: ${el.outerHTML.slice(0, 80)}`);
  }
  return [...new Set(found)];
}

const wanted = process.argv.slice(2);
const names = Object.keys(scenarios).filter((n) => !wanted.length || wanted.includes(n));
const site = await serve(DIST);
const browser = await (SAFARI ? webkit.launch() : chromium.launch({ channel: 'msedge' }));
/** On Windows the engine of Safari adds the zoom of the screen to every page, so a page has to be asked for in its own measure. */
const zoom = await (async () => {
  if (!SAFARI) return 1;
  const page = await browser.newPage({ viewport: { width: 1200, height: 600 } });
  const width = await page.evaluate(() => document.documentElement.clientWidth);
  await page.close();
  return 1200 / width;
})();
/** What this engine says about things that are only for others. */
const IDLE = /interactive-widget/;
const sites = [site];
let failed = 0;
/** These copy and paste, and there is only one clipboard: one after the other. */
const COPYING = ['sms', 'guide', 'shops'];
let clipboard = Promise.resolve();

async function play(name) {
  if (!COPYING.includes(name)) return run(name);
  clipboard = clipboard.then(() => run(name));
  return clipboard;
}

async function run(name) {
  const contexts = [];
  const strange = [];
  const open = async ({ width = 390, height = 844, url = site.url, hash = '', prepare, userAgent, reducedMotion = 'no-preference' } = {}) => {
    const phone = Math.min(width, height) < 700;
    const context = await browser.newContext({
      viewport: { width: Math.round(width * zoom), height: Math.round(height * zoom) }, isMobile: phone && !SAFARI, hasTouch: phone,
      locale: 'fa-IR', timezoneId: 'Asia/Tehran', userAgent, reducedMotion,
    });
    contexts.push(context);
    const origin = new URL(url).origin;
    const fresh = async () => {
      const page = await context.newPage();
      page.setDefaultTimeout(12_000);
      await page.clock.install({ time: START });
      page.on('pageerror', (e) => strange.push(`error in the page: ${e.message}`));
      page.on('console', (m) => ['error', 'warning'].includes(m.type()) && !(SAFARI && IDLE.test(m.text())) && strange.push(`console: ${m.text()}`));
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
  const own = async () => { const s = await serve(DIST); sites.push(s); return s; };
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
