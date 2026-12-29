import { Fragment, type ReactNode, useEffect, useRef, useState } from 'react';
import { en, fa } from '../core/digits.ts';
import { hidesCodes, keyOf, split } from '../core/sms.ts';
import { Jib } from './mascot.tsx';
import { Icon } from './parts.tsx';
import { isApple } from './platform.ts';
import { Sheet } from './sheet.tsx';
import { CODE_WORD, CUT, HIDING, wordsOf } from './sms.tsx';
import { choose, getState, setPrefs, useData, useStore } from './store.ts';
import { closeSheet, say } from './ui.ts';

/*
  A page cannot see the messages of a phone. The phone's own Shortcuts can: it writes every message with a certain word into
  one file, copies that file and says so. This is how that is made, one small step on each screen, in the order of the screens
  of Shortcuts. The place is kept, because the user goes back and forth between the two apps.

  Messages with a password go into the same file a moment before their purchase, because they name the shop. The phone takes
  the password out before it writes anything, and copies nothing: the user may be about to paste something else.
*/

const FILE = 'jib.txt';
const NEWS = 'پول جابه‌جا شد؛ جیب را باز کن';
/** A password, but never an amount: those are written in groups. */
const PASSWORD = '\\d{5,}';
const TEST_CODE = `${CODE_WORD} 123456`;
const testOf = (word: string): string => `${word} 1000`;

/** Names that stand on the buttons of the phone, in the order in which they are pressed. */
const Keys = ({ of }: { of: readonly string[] }) => (
  <p className="keys" dir="ltr">{of.map((k, i) => <Fragment key={k}>{i > 0 && <Icon name="prev" size={14} />}<kbd>{k}</kbd></Fragment>)}</p>
);

/** Something that has to be typed on the phone. One tap copies it. */
function Copy({ text }: { text: string }) {
  const [copied, setCopied] = useState(0);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(0), 1_800);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <button type="button" className="copy" data-copied={copied > 0 || undefined} aria-label={`کپیِ ${text}`} onClick={() => {
      navigator.clipboard.writeText(text).then(() => setCopied(copied + 1), () => say('کپی نشد؛ خودت همین را بنویس', { warn: true }));
    }}>
      <bdi>{text}</bdi><span key={copied} className={copied ? 'play' : undefined}><Icon name={copied ? 'check' : 'copy'} size={20} /></span><small>{copied ? 'کپی شد' : 'کپی'}</small>
    </button>
  );
}

/** A piece of the screen of the phone, to know it by. */
const Screen = ({ children }: { children: ReactNode }) => <div className="ios" dir="ltr">{children}</div>;
const Switch = ({ name, on }: { name: string; on: boolean }) => <p><span>{name}</span><i className={on ? 'switch on' : 'switch'} aria-label={on ? 'روشن' : 'خاموش'} role="img" /></p>;

/** `word` is what the messages have in common; `usual` is that word in the messages about money. */
interface Step { title: string; body: (word: string, usual: string) => ReactNode }

const START: readonly Step[] = [
  {
    title: 'یک خودکارِ تازه بساز',
    body: () => (
      <>
        <p>برنامه‌ی شورتکات را باز کن و این‌ها را به ترتیب بزن:</p>
        <Keys of={['Library', 'Automation', '+']} />
        <p>از فهرستی که می‌آید این را بزن:</p>
        <Keys of={['Message']} />
        <p className="hint">اگر پیش از آن صفحه‌ای آمد که می‌خواست کار را توضیح بدهی، این را بزن:</p>
        <Keys of={['Edit']} />
        {isApple && <a className="plain" href="shortcuts://">باز کردنِ شورتکات</a>}
      </>
    ),
  },
  {
    title: 'بگو کدام پیام‌ها',
    body: (word) => (
      <>
        <p>در خطِ بالا روی کلمه‌ی اول بزن و عوضش کن:</p>
        <Keys of={['Sender', 'Message']} />
        <p>این کلمه را کپی کن و در جای خالی بچسبان{word.endsWith(':') && '؛ دونقطه‌اش هم باشد'}:</p>
        <Copy text={word} />
        <Screen><p><span>When I receive a message where <b>Message</b> contains <b><bdi>{word}</bdi></b></span></p></Screen>
        <p className="hint">{word === CODE_WORD ? 'خودِ رمز جایی نوشته نمی‌شود؛ دو قدمِ دیگر کاری می‌کنیم که گوشی اول پاکش کند.' : 'این کلمه معمولاً در پیامکِ رمز نیست، پس رمزهایت جمع نمی‌شود.'} اگر زیرش یک خطِ خالی ماند که اسمِ فرستنده می‌خواست، به چپ بکش و پاکش کن.</p>
      </>
    ),
  },
  {
    title: 'بدونِ پرسیدن اجرا شود',
    body: () => (
      <>
        <p>فلشِ کنارِ همان خط را بزن. اولی روشن بماند و دومی را خاموش کن:</p>
        <Screen><Switch name="Automation" on /><Switch name="Confirm Before Run" on={false} /></Screen>
      </>
    ),
  },
];

const intoFile = (what: string, name: string): Step => ({
  title: 'پیام را در یک فایل بنویسد',
  body: () => (
    <>
      <p>پایینِ صفحه این را جست‌وجو و اضافه کن:</p>
      <Copy text="Append to Text File" />
      <p>جای متن، اول این سه علامت را بچسبان:</p>
      <Copy text={CUT} />
      <p>درست بعد از آن، از نوارِ بالای کیبورد {what} را بگذار:</p>
      <Keys of={[name]} />
      <p>جای مسیرِ فایل هم این اسم را بچسبان:</p>
      <Copy text={FILE} />
      <Screen><p><span>Append <b>{CUT}</b> <b>{name}</b> to <b>{FILE}</b></span></p></Screen>
      <p className="hint">اگر آن را در نوار ندیدی، این را بزن و از فهرست پیدایش کن:</p>
      <Keys of={['Select Variable']} />
    </>
  ),
});

const LOCKED: Step = {
  title: 'با گوشیِ قفل هم کار کند',
  body: () => (
    <>
      <p>دکمه‌ی اطلاعات را پایینِ صفحه بزن و به این بخش برو:</p>
      <Keys of={['ⓘ', 'Privacy']} />
      <Screen><Switch name="Allow Running When Locked" on /></Screen>
      <p>روشنش کن و برگرد تا ذخیره شود.</p>
    </>
  ),
};

/** For the messages about money. */
const STEPS: readonly Step[] = [
  ...START,
  intoFile('متغیرِ پیام', 'Shortcut Input'),
  {
    title: 'کپی کند و خبر بدهد',
    body: () => (
      <>
        <p>زیرِ همان، این سه را به ترتیب جست‌وجو و اضافه کن. خودشان به هم وصل می‌شوند:</p>
        <Copy text="Get Text from Input" />
        <Copy text="Copy to Clipboard" />
        <Copy text="Show Notification" />
        <p>متنِ سومی را پاک کن و این را بگذار:</p>
        <Copy text={NEWS} />
      </>
    ),
  },
  LOCKED,
  {
    title: 'امتحانش کنیم',
    body: (word) => (
      <>
        <p>این را از یک گوشیِ دیگر برای خودت پیامک کن:</p>
        <Copy text={testOf(word)} />
        <p>وقتی اعلانش آمد، برگرد این‌جا و دکمه‌ی پایین را بزن. اگر گوشی پرسید، این را بزن:</p>
        <Keys of={['Paste']} />
        <p className="hint">گوشیِ دیگری دمِ دست نیست؟ این صفحه را ببند. اولین پیامکِ بانک هم همین امتحان است.</p>
      </>
    ),
  },
];

/** For the messages with a password, which name the shop. The one at `HIDING` takes the password out. */
const SHOP_STEPS: readonly Step[] = [
  ...START,
  {
    title: 'خودِ رمز را پاک کند',
    body: () => (
      <>
        <p>پایینِ صفحه این را جست‌وجو و اضافه کن:</p>
        <Copy text="Replace Text" />
        <p>در جای خالیِ اول این را بچسبان؛ یعنی هر عددِ پنج‌رقمی و بلندتر:</p>
        <Copy text={PASSWORD} />
        <p>جای خالیِ دوم خالی بماند. در سومی متغیرِ پیام را بگذار:</p>
        <Keys of={['Shortcut Input']} />
        <p>فلشِ کنارش را بزن و این را روشن کن:</p>
        <Screen>
          <p><span>Replace <b>{PASSWORD}</b> with <b className="blank">&nbsp;</b> in <b>Shortcut Input</b></span></p>
          <Switch name="Regular Expression" on />
        </Screen>
        <p className="hint">مبلغ پاک نمی‌شود، چون با ویرگول نوشته شده.</p>
      </>
    ),
  },
  intoFile('نتیجه‌ی قدمِ قبل', 'Updated Text'),
  LOCKED,
  {
    title: 'امتحانش کنیم',
    body: (_, usual) => (
      <>
        <p>این دو را به همین ترتیب از یک گوشیِ دیگر برای خودت پیامک کن:</p>
        <Copy text={TEST_CODE} />
        <Copy text={testOf(usual)} />
        <p>وقتی اعلانِ دومی آمد، برگرد این‌جا و دکمه‌ی پایین را بزن.</p>
        <p className="hint">گوشیِ دیگری دمِ دست نیست؟ این صفحه را ببند. بعد از اولین خریدِ اینترنتی خودم نگاه می‌کنم که درست کار کرده یا نه.</p>
      </>
    ),
  },
];

/** What is wrong with what the phone copied, or null when it is as it should be. */
export function problemOf(copied: string, word: string): string | null {
  const plain = (text: string): string => en(text).replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\s+/g, ' ');
  const found = plain(copied).includes(testOf(word));
  if (!found) return `پیامِ امتحان در چیزی که کپی شده نبود. اگر اعلان نیامد، قدمِ ${fa(2)} و ${fa(3)} را نگاه کن؛ اگر آمد، قدمِ ${fa(5)} را.`;
  return copied.includes(CUT) ? null : `پیام رسید، ولی سه علامتِ اولش نیست. قدمِ ${fa(4)} را نگاه کن.`;
}

/** The same for the messages with a password. */
function problemOfCodes(copied: string): string | null {
  const hidden = hidesCodes(copied);
  if (hidden === null) return `پیامِ اول در فایل نبود. قدمِ ${fa(2)} و ${fa(3)} را نگاه کن و بعد قدمِ ${fa(5)} را.`;
  return hidden ? null : `پیام رسید، ولی خودِ رمز پاک نشده بود. قدمِ ${fa(HIDING + 1)} را نگاه کن.`;
}

export function GuideSheet({ of }: { of?: string | undefined }) {
  const { feeds } = useData();
  const { guideAt, guideDone } = useStore((s) => s.prefs);
  const [usual] = useState(() => wordsOf(feeds));
  const [word, setWord] = useState(() => of ?? [...usual, CODE_WORD].find((w) => !guideDone.includes(w)) ?? usual[0]!);
  const shops = word === CODE_WORD;
  const steps = shops ? SHOP_STEPS : STEPS;
  const [at, setAt] = useState(() => (guideDone.includes(word) ? 0 : Math.min(guideAt, steps.length - 1)));
  const [works, setWorks] = useState(false);
  const [problem, setProblem] = useState<{ text: string; n: number } | null>(null);
  const step = steps[at]!;
  const last = at === steps.length - 1;
  const body = useRef<HTMLDivElement>(null);
  const to = (next: number): void => {
    setProblem(null);
    setAt(next);
    // What is finished is only looked at again.
    if (!guideDone.includes(word)) choose({ guideAt: next });
    body.current?.closest('.sheet-body')?.scrollTo(0, 0);
  };

  const check = async (): Promise<void> => {
    const copied = await navigator.clipboard.readText().catch(() => null);
    const wrong = copied === null ? 'گوشی اجازه نداد. دوباره بزن.' : shops ? problemOfCodes(copied) : problemOf(copied, word);
    if (wrong) return setProblem({ text: wrong, n: (problem?.n ?? 0) + 1 });
    // The message of the test is not about money and is never asked about.
    const tests = split(copied!).messages.filter((m) => usual.some((w) => problemOf(`${CUT}${m}`, w) === null)).map(keyOf);
    const { prefs } = getState();
    await setPrefs({ guideAt: 0, guideDone: [...new Set([...prefs.guideDone, word])], smsSkipped: [...new Set([...prefs.smsSkipped, ...tests])], ...(shops ? { codesShown: false } : {}) });
    setWorks(true);
  };

  if (works) {
    const next = [...usual, CODE_WORD].find((w) => w !== word && !guideDone.includes(w));
    const again = (): void => {
      setWord(next!);
      setAt(0);
      setWorks(false);
    };
    return (
      <Sheet title="راه افتاد" onClose={closeSheet} foot={next
        ? <><button type="button" className="plain" onClick={closeSheet}>بعداً</button><button type="button" className="main" onClick={again}>{next === CODE_WORD ? 'این را هم راه بینداز' : 'حالا برای آن یکی'}</button></>
        : <button type="button" className="main" onClick={closeSheet}>باشد</button>}>
        <div className="finish"><Jib mood="joy" /></div>
        <p className="ask">{shops ? 'از این به بعد خریدِ اینترنتی با اسمِ فروشگاهش می‌آید.' : 'هر وقت پولی جابه‌جا شد، گوشی خبرت می‌کند.'}</p>
        <p className="ask-sub">{shops ? 'هر فروشگاه را یک بار می‌پرسم؛ دفعه‌های بعد خودم در همان دسته می‌گذارمش.' : 'جیب را باز کن و «پیامک‌های تازه را بخوان» را بزن؛ همین.'}</p>
        {next && (next === CODE_WORD
          ? <p className="ask small">پیامکِ رمز معمولاً اسمِ فروشگاه را دارد. اگر گوشی آن را هم بدونِ خودِ رمز بنویسد، دیگر نمی‌پرسم هر خرید از کجا بود.</p>
          : <p className="ask small">پیامک‌های یکی از حساب‌هایت کلمه‌ی دیگری دارد: <b className="inline"><bdi>{next}</bdi></b><br />همین قدم‌ها را یک بارِ دیگر با آن برو.</p>)}
      </Sheet>
    );
  }

  return (
    <Sheet tall title={step.title} about="guide" onClose={closeSheet} foot={
      <>
        {at > 0 && <button type="button" className="plain" onClick={() => to(at - 1)}>قبلی</button>}
        <button type="button" className="main" onClick={() => (last ? void check() : to(at + 1))}>{last ? 'اعلان آمد؛ نگاه کن' : 'انجام شد، بعدی'}</button>
      </>
    }>
      <div ref={body} className="so-far" role="img" aria-label={`قدمِ ${fa(at + 1)} از ${fa(steps.length)}`}>{steps.map((s, i) => <i key={s.title} data-done={i <= at || undefined} />)}</div>
      {!isApple && at === 0 && <p className="hint">این کارها روی خودِ آیفون است. جیب را آن‌جا باز کن تا دکمه‌های کپی هم به کارت بیاید.</p>}
      <div key={`step${at}`} className="guide">{step.body(word, usual[0]!)}</div>
      {problem && <p key={problem.n} className="hint warn nope" role="alert">{problem.text}</p>}
    </Sheet>
  );
}
