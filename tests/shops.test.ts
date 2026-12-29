import { describe, expect, test } from 'vitest';
import { type Category, type Feed, MISC_ID, type Txn } from '../src/core/model.ts';
import { entriesOf, type Found, hintOf, keyOf, read, sortOut, usualOf } from '../src/core/sms.ts';

// Every bank, shop and number here is made up.
const TODAY = '1405-10-08';
const at = { day: TODAY, time: '18:00' };
let n = 0;
const base = () => ({ id: `r${++n}`, updatedAt: n, by: 'a' });
const txn = (extra: Partial<Txn>): Txn => ({
  ...base(), type: 'txn', kind: 'out', accountId: 'one', amount: 1_000_000, day: '1405-10-05', time: '10:00', createdAt: n, ...extra,
});
const category = (id: string, extra: Partial<Category> = {}): Category => ({ ...base(), type: 'category', name: id, icon: 'shapes', essential: false, order: n, limits: {}, ...extra, id });
const [FOOD, CLOTHES] = ['food', 'clothes'];
const categories = [category(FOOD), category(CLOTHES)];

/** What comes a moment before a purchase. The phone has already taken the password itself out. */
const code = (shop: string, amount: string): string => `بانك نمونه\nخرید\n${shop}\nمبلغ ${amount}\nرمز `;
const done = (amount: string, time: string, what = 'خرید', sign = '-'): string => `بانک نمونه\n${what}: ${amount}${sign}\nحساب: 40015577\n1405/10/07-${time}`;
const shape = read(done('1,000', '10:00'), TODAY);
const feed: Feed = { ...base(), type: 'feed', accountId: 'one', brand: shape.brand!, mark: shape.mark!, frame: shape.frame };
const sort = (messages: string[], txns: Txn[] = [], feeds = [feed]) => sortOut(messages.join('\n###'), { feeds, txns, skipped: new Set(), today: TODAY });
const shops = (messages: string[], txns: Txn[] = []) => sort(messages, txns).fresh.map((f) => f.shop);

describe('what a message with a password says about the purchase', () => {
  const PASSWORD = '7654321';
  test.each([
    ['one thing on each line', `بانك نمونه\nخرید\nفروشگاه آفتاب\nمبلغ 1,234,000\nرمز ${PASSWORD}`, 'فروشگاه آفتاب', 1_234_000],
    ['the password already taken out by the phone', 'بانك نمونه\nخرید\nفروشگاه آفتاب\nمبلغ 1,234,000\nرمز ', 'فروشگاه آفتاب', 1_234_000],
    ['a bill', `بانك نمونه\nپرداخت\nقبض برق\nمبلغ 480,000\nرمز ${PASSWORD}`, 'قبض برق', 480_000],
    ['Arabic letters, and a last word that was cut off', `بانك نمونه\nخرید\nكتاب هاي آفتاب ا\nمبلغ 2,150,000\nرمز ${PASSWORD}`, 'کتاب های آفتاب', 2_150_000],
    ['more words about the password', `کیف نمونه\nبفرمایید رمز پویا\nخرید\nکافه آفتاب\nمبلغ: 640,000 ریال\nرمز: ${PASSWORD}\n07:52`, 'کافه آفتاب', 640_000],
    ['the shop behind a word for it', `پذیرنده: کافه آفتاب\nمبلغ: 500,000 ریال\nرمز پویا: ${PASSWORD}`, 'کافه آفتاب', 500_000],
    ['the word for a shop as a label', `خرید اینترنتی\nفروشگاه: آفتاب\nمبلغ: 500,000 ریال\nرمز: ${PASSWORD}`, 'آفتاب', 500_000],
    ['all in one sentence', `خرید از کافه آفتاب به مبلغ 1,234,000 ریال، رمز: ${PASSWORD}`, 'کافه آفتاب', 1_234_000],
    ['the password first', `رمز پویا: ${PASSWORD}\nبرای خرید از کافه آفتاب\nمبلغ: 500,000 ریال`, 'کافه آفتاب', 500_000],
    ['an amount in toman', `خرید\nکافه آفتاب\nمبلغ: 50,000 تومان\nرمز: ${PASSWORD}`, 'کافه آفتاب', 500_000],
    ['a shop with a number in its name', `خرید\nهایپر ۲۴\nمبلغ: 500,000 ریال\nرمز: ${PASSWORD}`, 'هایپر ۲۴', 500_000],
    ['the card between the shop and the amount', `خرید\nکافه آفتاب\nکارت 6037**1234\nمبلغ 500,000\nرمز ${PASSWORD}`, 'کافه آفتاب', 500_000],
    ['the amount above the shop', `خرید 500,000 ریال\nکافه آفتاب\nرمز: ${PASSWORD}`, 'کافه آفتاب', 500_000],
    ['a transfer to somebody', `بانک نمونه\nانتقال وجه\nسارا نمونه\nمبلغ 3,000,000\nرمز ${PASSWORD}`, 'سارا نمونه', 3_000_000],
  ])('%s', (_, text, shop, amount) => {
    expect(hintOf(text)).toEqual({ shop, amount });
    expect(JSON.stringify(hintOf(text))).not.toContain(PASSWORD);
  });

  test.each([
    ['a code to sign in', `رمز ورود شما: ${PASSWORD}`],
    ['no shop', `بانک نمونه\nخرید\nمبلغ: 500,000\nرمز: ${PASSWORD}`],
    ['no shop, but other lines', `بانک نمونه\nمشتری گرامی\nخرید اینترنتی\nمبلغ: 500,000 ریال\nرمز: ${PASSWORD}\nاعتبار: 2 دقیقه\nاین رمز را به کسی ندهید`],
    ['no amount', `بانک نمونه\nخرید\nکافه آفتاب\nرمز: ${PASSWORD}`],
    ['the password without its name beside it', `خرید ${PASSWORD}\nمبلغ 500,000 ریال با رمز پویا`],
    ['a purchase itself', done('500,000', '12:00')],
  ])('nothing from %s', (_, text) => expect(hintOf(text)).toBeNull());
});

describe('the password never gets into the name of the shop', () => {
  test.each([
    ['خرید از کافه آفتاب رمز 735160 مبلغ 500,000 ریال'],
    ['خرید از کافه آفتاب رمز: 735160 مبلغ 500,000 ریال'],
    ['خرید از کافه آفتاب با رمز پویا 735160 به مبلغ 500,000 ریال'],
    ['پذیرنده: کافه آفتاب، رمز پویا: 735160\nمبلغ: 500,000 ریال'],
    ['فروشگاه: کافه آفتاب - رمز 735160\nمبلغ: 500,000 ریال'],
    ['پذیرنده: کافه آفتاب (كد تأييد ۷۳۵۱۶۰)\nمبلغ: 500,000 ریال\nرمز پویا'],
    ['رمز پویا\nمبلغ: 500,000 ریال\nپذیرنده: کافه آفتاب 735160'],
    ['خرید\nکافه آفتاب 735160\nمبلغ 500,000\nرمز پویا'],
    ['خرید\nکافه آفتاب ۷۳۵۱\nمبلغ 500,000\nرمز پویا'],
    ['رمز پویای خرید از کافه آفتاب 735160 است، مبلغ 500,000 ریال'],
    ['خرید از کافه آفتاب\nمبلغ: 500,000 ریال\nکد 735160'.replace('کد', 'رمز/کد')],
  ])('%s', (text) => {
    expect(hintOf(text)).toEqual({ shop: 'کافه آفتاب', amount: 500_000 });
    // The same after the phone has taken it out.
    expect(hintOf(text.replace(/[\d۰-۹]{4,}/g, ''))).toEqual({ shop: 'کافه آفتاب', amount: 500_000 });
  });

  test('nothing is left when the line begins with it', () => {
    for (const text of ['پذیرنده: 735160 کافه آفتاب\nمبلغ: 500,000 ریال\nرمز پویا', 'خرید از رمز 735160 مبلغ 500,000 ریال']) expect(JSON.stringify(hintOf(text))).not.toContain('735160');
  });
});

describe('the name of a shop finds its purchase', () => {
  test('the one that follows with the same amount', () => {
    expect(shops([code('کافه آفتاب', '500,000'), done('500,000', '12:00')])).toEqual(['کافه آفتاب']);
    expect(shops([code('کافه آفتاب', '500,000'), done('510,000', '12:00')])).toEqual([undefined]);
  });
  test('the last password counts when it was asked for more than once', () => {
    expect(shops([code('کافه آفتاب', '500,000'), code('کتاب آفتاب', '500,000'), done('500,000', '12:00')])).toEqual(['کتاب آفتاب']);
  });
  test('it is used once', () => {
    expect(shops([code('کافه آفتاب', '500,000'), done('500,000', '12:00'), done('500,000', '12:05')])).toEqual(['کافه آفتاب', undefined]);
  });
  test('a purchase that is already written down uses it too', () => {
    const old = done('500,000', '12:00');
    expect(shops([code('کافه آفتاب', '500,000'), old, done('500,000', '12:05')], [txn({ sms: [keyOf(old)] })])).toEqual([undefined]);
  });
  test('a purchase that was never made does not name a later one', () => {
    const others = ['12:01', '12:02', '12:03'].map((time, i) => done(`${i + 1}00,000`, time));
    expect(shops([code('کافه آفتاب', '500,000'), ...others.slice(1), done('500,000', '12:05')]).at(-1)).toBe('کافه آفتاب');
    expect(shops([code('کافه آفتاب', '500,000'), ...others, done('500,000', '12:05')]).at(-1)).toBeUndefined();
  });
  test('money that came in does not take it', () => {
    expect(shops([code('کافه آفتاب', '500,000'), done('500,000', '12:00', 'واریز', '+'), done('500,000', '12:05')])).toEqual([undefined, 'کافه آفتاب']);
  });
  test('a message that nobody knows yet keeps it until it is asked about', () => {
    const { unknown, secrets } = sort([code('کافه آفتاب', '500,000'), done('500,000', '12:00')], [], []);
    expect([unknown[0]!.shop, secrets]).toEqual(['کافه آفتاب', 1]);
  });
});

describe('what is written down with the name of a shop', () => {
  const bought = (shop: string | undefined, amount = 500_000, way: 'in' | 'out' = 'out', key = 'k', accountId = 'one', time = '12:00'): Found => ({
    key, text: key, feed: { ...feed, accountId }, reading: { ...read('', TODAY), way, amount, day: '1405-10-07', time }, ...(shop ? { shop } : {}),
  });
  const usual = (id: string, note: string, day = '1405-10-01', extra: Partial<Txn> = {}): Txn => txn({ note, categoryId: id, day, ...extra });

  test('the first time it only has the name', () => {
    const { add } = entriesOf([bought('کافه آفتاب')], [], at, categories);
    expect(add).toHaveLength(1);
    expect(add[0]).toMatchObject({ kind: 'out', amount: 500_000, note: 'کافه آفتاب' });
    expect(add[0]).not.toHaveProperty('categoryId');
  });
  test('from then on it goes where the last ones went', () => {
    expect(entriesOf([bought('کافه آفتاب')], [usual(FOOD, 'کافه آفتاب')], at, categories).add[0]).toMatchObject({ note: 'کافه آفتاب', categoryId: FOOD });
  });
  test('what was written by hand takes the name, and keeps its own', () => {
    const [plain, own] = [txn({ amount: 500_000, day: '1405-10-07', time: '12:10' }), txn({ amount: 500_000, day: '1405-10-07', time: '12:10', note: 'ناهار', categoryId: CLOTHES })];
    expect(entriesOf([bought('کافه آفتاب')], [plain, usual(FOOD, 'کافه آفتاب')], at, categories).change[0]![1]).toMatchObject({ note: 'کافه آفتاب', categoryId: FOOD });
    const named = txn({ amount: 500_000, day: '1405-10-07', time: '12:10', categoryId: CLOTHES });
    expect({ ...named, ...entriesOf([bought('کافه آفتاب')], [named, usual(FOOD, 'کافه آفتاب')], at, categories).change[0]![1] }).toMatchObject({ note: 'کافه آفتاب', categoryId: CLOTHES });
    const kept = { ...own, ...entriesOf([bought('کافه آفتاب')], [own, usual(FOOD, 'کافه آفتاب')], at, categories).change[0]![1] };
    expect(kept).toMatchObject({ note: 'ناهار', categoryId: CLOTHES });
  });
  test('money moved between the own accounts has no shop', () => {
    const { add } = entriesOf([bought('سارا نمونه', 3_000_000), bought(undefined, 3_000_000, 'in', 'k2', 'two')], [], at, categories);
    expect(add).toHaveLength(1);
    expect(add[0]).toMatchObject({ kind: 'move' });
    expect(add[0]).not.toHaveProperty('note');
  });

  describe('where things from a shop usually go', () => {
    test('only when the last three agree', () => {
      expect(usualOf('کافه آفتاب', [], categories)).toBeUndefined();
      const two = [usual(FOOD, 'کافه آفتاب', '1405-10-01'), usual(CLOTHES, 'کافه آفتاب', '1405-10-02')];
      expect(usualOf('کافه آفتاب', two, categories)).toBeUndefined();
      const later = ['03', '04', '05'].map((d) => usual(FOOD, 'کافه آفتاب', `1405-10-${d}`));
      expect(usualOf('کافه آفتاب', [...two, ...later.slice(0, 2)], categories)).toBeUndefined();
      expect(usualOf('کافه آفتاب', [...two, ...later], categories)).toBe(FOOD);
    });
    test('however it is spelled', () => expect(usualOf('کتاب های آفتاب', [usual(FOOD, 'كتاب‌هاي آفتاب')], categories)).toBe(FOOD));
    test('not into a category that was put away, and not from what has none or came in', () => {
      expect(usualOf('کافه آفتاب', [usual(FOOD, 'کافه آفتاب')], [category(FOOD, { hidden: true })])).toBeUndefined();
      expect(usualOf('کافه آفتاب', [usual('gone', 'کافه آفتاب')], categories)).toBeUndefined();
      expect(usualOf('کافه آفتاب', [usual(CLOTHES, 'کافه آفتاب', TODAY, { kind: 'in' }), usual(FOOD, 'کافه آفتاب')], categories)).toBe(FOOD);
      expect(usualOf('کافه آفتاب', [txn({ note: 'کافه آفتاب', day: TODAY }), usual(FOOD, 'کافه آفتاب')], categories)).toBe(FOOD);
      // What was shared with others went where the journey goes.
      expect(usualOf('کافه آفتاب', [usual(CLOTHES, 'کافه آفتاب', TODAY, { shared: { group: 'x', paid: {}, parts: {} } }), usual(FOOD, 'کافه آفتاب')], categories)).toBe(FOOD);
    });
  });
  test('a fee of the bank is still a fee', () => {
    const fee = bought('کافه آفتاب', 50_000);
    expect(entriesOf([{ ...fee, reading: { ...fee.reading, fee: true } }], [], at, categories).add[0]).toMatchObject({ categoryId: MISC_ID, note: 'کارمزدِ بانک' });
  });
});
