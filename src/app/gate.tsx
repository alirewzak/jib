import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BANKS } from '../core/model.ts';
import type { Rial } from '../core/money.ts';
import { canUseFace } from '../vault/face.ts';
import { WrongPass } from '../vault/vault.ts';
import { nextName } from './accounts.tsx';
import { Jib, type Mood } from './mascot.tsx';
import { Icon, MoneyInput, NewVersion } from './parts.tsx';
import { faceName, isApple, isInstalled, takeFile } from './platform.ts';
import { fileProblem, InstallSteps, PassAdvice, PassField, PassName, passProblem } from './settings.tsx';
import { boot, followState, getState, prepareFace, showSample, start, startFromFile, unlock, unlockWithFace, useStore, wipe } from './store.ts';
import { cell } from './ui.ts';

/** The new passcode, kept for one screen only: the one that offers Face ID right after the first start. */
export const offer = cell<string | null>(null);
// Locked before the question was answered: then the passcode may not stay in the memory.
followState(() => {
  if (getState().phase === 'locked' && offer.get() !== null) offer.set(null);
});

/** The pocket at the top of the screens before the app opens. While a passcode is typed it politely looks away. */
const Doorman = ({ mood = 'glad', full = 1, greet = false, small = false, no = 0 }: { mood?: Mood; full?: number; greet?: boolean; small?: boolean; no?: number }) => (
  <div key={no} className={`doorman${small ? ' small' : ''}${no ? ' nope' : ''}`}><Jib mood={mood} full={full} greet={greet} /></div>
);

interface Row { key: number; name: string; amount: Rial | null }

/** First run: a passcode, then the accounts with what is in them today. */
export function First() {
  const [step, setStep] = useState<'hello' | 'pass' | 'accounts' | 'file'>('hello');
  const [one, setOne] = useState('');
  const [two, setTwo] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const [cash, setCash] = useState<Rial | null>(null);
  const [file, setFile] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  // Before anything can be typed, or the first letters would go to the title.
  useLayoutEffect(() => title.current?.focus(), [step]);

  const to = (next: typeof step): void => { setProblem(null); setStep(next); };
  const run = async (work: () => Promise<void>): Promise<void> => {
    setBusy(true);
    setProblem(null);
    try {
      if (await canUseFace()) offer.set(one);
      await work();
    } catch (e) {
      offer.set(null);
      // Another window was faster. What it began is behind the lock.
      if (e instanceof Error && e.message === 'already in use') return boot();
      setProblem(step === 'file' ? fileProblem(e) : 'ذخیره نشد. جای خالیِ دستگاه را نگاه کن و دوباره بزن.');
      setBusy(false);
    }
  };
  const mustInstall = isApple && !isInstalled;

  return (
    <main className="gate">
      {(step === 'hello' || step === 'file') && <NewVersion above />}
      {step === 'hello' && (
        <>
          <Doorman greet />
          <h1 ref={title} tabIndex={-1} className="name">جیب</h1>
          <p className="lead">خرج و دخلت را بنویس و ببین پولت کجا می‌رود.</p>
          {mustInstall ? <><p>اول روی صفحه‌ی گوشی بگذارش تا داده‌ات امن بماند:</p><InstallSteps /></>
            : <button type="button" className="main wide" onClick={() => to('pass')}>شروع کن</button>}
          <button type="button" className="plain wide" onClick={showSample}>اول یک نمونه ببینم</button>
          {!mustInstall && (
            <button type="button" className="link" onClick={() => void takeFile().then((text) => {
              if (text === null) return;
              setFile(text);
              to('file');
            })}>از دستگاهِ دیگرم فایل دارم</button>
          )}
        </>
      )}

      {step === 'pass' && (
        <form onSubmit={(e) => {
          e.preventDefault();
          const wrong = passProblem(one, two);
          if (wrong) setProblem(wrong);
          else to('accounts');
        }}>
          <Doorman small mood={one || two ? 'shy' : 'glad'} />
          <h1 ref={title} tabIndex={-1}>یک رمز بگذار</h1>
          <p>همه‌ی نوشته‌هایت با این رمز قفل می‌شود. اگر گم شود، هیچ‌کس نمی‌تواند بازش کند؛ پس در برنامه‌ی رمزهای گوشی نگهش دار.</p>
          <PassName />
          <PassField label="رمز" value={one} onChange={setOne} fresh />
          <PassField label="تکرارِ رمز" value={two} onChange={setTwo} fresh />
          <PassAdvice pass={one} />
          {problem && <p className="hint warn" role="alert">{problem}</p>}
          <button type="submit" className="main wide">بعدی</button>
          <button type="button" className="link" onClick={() => to('hello')}>برگرد</button>
        </form>
      )}

      {step === 'accounts' && (
        <form onSubmit={(e) => {
          e.preventDefault();
          void run(() => start(one, rows.map((r) => ({ name: r.name, opening: r.amount ?? 0 })), cash ?? 0));
        }}>
          <Doorman small mood={busy ? 'thinking' : 'glad'} full={Math.min(1, (rows.filter((r) => r.amount).length + (cash ? 1 : 0)) / 3)} />
          <h1 ref={title} tabIndex={-1}>الان چقدر پول داری؟</h1>
          <p>بانک‌هایت را بزن و عددِ امروزِ هر حساب را بنویس. از یک بانک دو حساب داری؟ دو بار بزن.</p>
          <div className="banks">
            {BANKS.map((b) => <button type="button" key={b} onClick={() => setRows([...rows, { key: Date.now() + rows.length, name: nextName(b, rows.map((r) => r.name)), amount: null }])}>{b}</button>)}
          </div>
          {rows.map((r) => (
            <div className="account-row" key={r.key}>
              <MoneyInput label={r.name} value={r.amount} onChange={(amount) => setRows(rows.map((x) => (x.key === r.key ? { ...x, amount } : x)))} />
              <button type="button" className="round" aria-label={`برداشتنِ ${r.name}`} onClick={() => setRows(rows.filter((x) => x.key !== r.key))}><Icon name="x" size={20} /></button>
            </div>
          ))}
          <MoneyInput label="پولِ نقد" value={cash} onChange={setCash} />
          {problem && <p className="hint warn" role="alert">{problem}</p>}
          <button type="submit" className="main wide" disabled={busy}>{busy ? 'کمی صبر کن…' : 'تمام'}</button>
          <p className="soft">بعداً هم می‌توانی حساب اضافه کنی یا عددها را درست کنی.</p>
        </form>
      )}

      {step === 'file' && (
        <form onSubmit={(e) => { e.preventDefault(); void run(() => startFromFile(file, one)); }}>
          <Doorman small mood={busy ? 'thinking' : problem ? 'sorry' : one ? 'shy' : 'glad'} />
          <h1 ref={title} tabIndex={-1}>رمزِ همان دستگاه</h1>
          <p>همان رمزی را بزن که روی دستگاهِ اول گذاشته‌ای. این‌جا هم با همان باز می‌شود.</p>
          <PassName />
          <PassField label="رمز" value={one} onChange={setOne} />
          {problem && <p className="hint warn" role="alert">{problem}</p>}
          <button type="submit" className="main wide" disabled={busy || !one}>{busy ? 'کمی صبر کن…' : 'باز کن'}</button>
          <button type="button" className="link" onClick={() => to('hello')}>برگرد</button>
        </form>
      )}
    </main>
  );
}

export function Lock() {
  const face = useStore((s) => s.face);
  const [pass, setPass] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState(0);
  const asked = useRef(false);

  const withFace = async (loud: boolean): Promise<void> => {
    try {
      await unlockWithFace();
    } catch {
      if (loud) setProblem('باز نشد. رمز را بزن.');
    }
  };
  // Asks for the face by itself once somebody looks; if the system wants a tap first, the button below is there.
  useEffect(() => {
    const ask = (): void => {
      if (!face || asked.current || document.hidden) return;
      asked.current = true;
      void withFace(false);
    };
    ask();
    document.addEventListener('visibilitychange', ask);
    return () => document.removeEventListener('visibilitychange', ask);
  }, [face]);

  const open = async (): Promise<void> => {
    setBusy(true);
    setProblem(null);
    try {
      await unlock(pass);
    } catch (e) {
      setBusy(false);
      setPass('');
      setWrong(wrong + 1);
      setProblem(e instanceof WrongPass ? 'رمز درست نیست.' : 'باز نشد. برنامه را ببند و دوباره باز کن.');
    }
  };
  return (
    <main className="gate">
      <NewVersion above />
      <Doorman mood={busy ? 'thinking' : pass ? 'shy' : problem ? 'sorry' : 'asleep'} no={wrong} />
      <h1 className="name">جیب</h1>
      <form onSubmit={(e) => { e.preventDefault(); void open(); }}>
        <PassName />
        <PassField label="رمز" value={pass} onChange={setPass} autoFocus={!face} />
        {problem && <p className="hint warn" role="alert">{problem}</p>}
        <button type="submit" className="main wide" disabled={busy || !pass}>{busy ? 'کمی صبر کن…' : 'باز کن'}</button>
      </form>
      {face && <button type="button" className="plain wide" onClick={() => void withFace(true)}><Icon name="face" size={20} />با {faceName}</button>}
      <details className="more">
        <summary>رمز یادم نیست</summary>
        <p>راهی برای برگرداندنش نیست. اگر رمز پیدا نشد، می‌توانی همه‌چیز را روی این دستگاه پاک کنی و از نو شروع کنی.</p>
        <Forget />
      </details>
    </main>
  );
}

function Forget() {
  const [typed, setTyped] = useState('');
  return (
    <>
      <label className="field"><span>برای مطمئن شدن بنویس: پاک کن</span><input value={typed} onChange={(e) => setTyped(e.target.value)} /></label>
      <button type="button" className="plain wide danger" disabled={typed.trim() !== 'پاک کن'} onClick={() => void wipe()}>همه را پاک کن و از نو</button>
    </>
  );
}

const onDone = (): void => offer.set(null);

/** Offered once, right after the first start, while the passcode is still at hand. */
export function OfferFace({ pass }: { pass: string }) {
  const [problem, setProblem] = useState(false);
  const [step, setStep] = useState<(() => Promise<void>) | null>(null);
  useEffect(() => void prepareFace(pass).then((s) => setStep(() => s), onDone), [pass]);
  return (
    <main className="gate">
      <Doorman mood={problem ? 'sorry' : 'joy'} />
      <h1 className="asked">دفعه‌ی بعد با {faceName} باز شود؟</h1>
      <p className="asked">آن‌وقت لازم نیست هر بار رمز را بزنی.</p>
      {problem && <p className="hint warn" role="alert">این دستگاه اجازه نداد. همان رمز را می‌زنی.</p>}
      <button type="button" className="main wide" disabled={!step} onClick={() => void step!().then(onDone, () => setProblem(true))}><Icon name="face" size={20} />بله، فعال کن</button>
      <button type="button" className="plain wide" onClick={onDone}>نه، با رمز</button>
    </main>
  );
}
