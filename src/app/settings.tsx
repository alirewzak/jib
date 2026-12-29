import { useEffect, useState } from 'react';
import { fa } from '../core/digits.ts';
import { checkCode } from '../core/merge.ts';
import { now } from '../core/shamsi.ts';
import { passLength, samePass } from '../vault/crypto.ts';
import { canUseFace } from '../vault/face.ts';
import { BadFile, WrongPass } from '../vault/vault.ts';
import { Title } from './info.tsx';
import { NotesGroup } from './note.tsx';
import { Icon, Item } from './parts.tsx';
import { faceName, giveFile, isApple, isInstalled, takeFile, useInstall } from './platform.ts';
import {
  backupText, bringIn, choose, forgetFace, leaveSample, lock, newPass, prepareFace, setPrefs, useStore, wipe,
} from './store.ts';
import { Sheet } from './sheet.tsx';
import { SmsGroup } from './sms.tsx';
import { closeSheet, openSheet, say, type SheetState } from './ui.ts';

const DAY = 86_400_000;
export const SHORTEST_PASS = 6;

/** A passcode, and an eye to look at what was typed. `first` is for the field a sheet opens with. */
export function PassField({ label, value, onChange, fresh = false, autoFocus = false, first = false }: {
  label: string; value: string; onChange: (value: string) => void; fresh?: boolean; autoFocus?: boolean; first?: boolean;
}) {
  const [seen, setSeen] = useState(false);
  return (
    <div className="secret">
      <label className="field"><span>{label}</span>
        <input type={seen ? 'text' : 'password'} dir="ltr" autoCapitalize="off" autoCorrect="off" spellCheck={false} autoComplete={fresh ? 'new-password' : 'current-password'} value={value} autoFocus={autoFocus} data-first={first || undefined} onChange={(e) => onChange(e.target.value)} />
      </label>
      <button type="button" className="round" aria-label="دیدنِ نوشته" aria-pressed={seen} onMouseDown={(e) => e.preventDefault()} onClick={() => setSeen(!seen)}><Icon name={seen ? 'eye-off' : 'eye'} size={20} /></button>
    </div>
  );
}

/** Lets the phone's password app keep the passcode under a clear name. */
export const PassName = () => <input className="away" type="text" autoComplete="username" value="Jib" readOnly tabIndex={-1} aria-hidden="true" />;

/** What is wrong with a new passcode, in words, or null. */
export const passProblem = (one: string, two: string): string | null =>
  passLength(one) < SHORTEST_PASS ? `رمز دستِ‌کم ${fa(SHORTEST_PASS)} حرف یا رقم باشد.` : samePass(one, two) ? null : 'تکرارِ رمز با خودش یکی نیست.';

/** Digits alone are soon tried out by a machine, once somebody has the backup file. */
export const PassAdvice = ({ pass }: { pass: string }) => passLength(pass) >= SHORTEST_PASS && /^\p{Nd}{1,11}$/u.test(pass.trim())
  && <p className="hint">این رمز فقط رقم است. با چند حرف کنارش، فایلِ پشتیبانت برای دیگران خیلی سخت‌تر باز می‌شود.</p>;

function PassSheet({ onClose }: { onClose: () => void }) {
  const [from, setFrom] = useState('');
  const [one, setOne] = useState('');
  const [two, setTwo] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async (): Promise<void> => {
    const wrong = passProblem(one, two);
    if (wrong) return setProblem(wrong);
    setBusy(true);
    try {
      await newPass(from, one);
      onClose();
      say('رمز عوض شد');
    } catch (e) {
      setBusy(false);
      setProblem(e instanceof WrongPass ? 'رمزِ فعلی درست نیست.' : 'ذخیره نشد. جای خالیِ دستگاه را نگاه کن و دوباره بزن.');
    }
  };
  return (
    <Sheet tall title="عوض کردنِ رمز" about="pass" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <PassName />
        <PassField label="رمزِ فعلی" value={from} onChange={setFrom} first />
        <PassField label="رمزِ تازه" value={one} onChange={setOne} fresh />
        <PassField label="تکرارِ رمزِ تازه" value={two} onChange={setTwo} fresh />
        <PassAdvice pass={one} />
        {problem && <p className="hint warn" role="alert">{problem}</p>}
        <button type="submit" className="main wide" disabled={busy}>{busy ? 'کمی صبر کن…' : 'عوض کن'}</button>
      </form>
    </Sheet>
  );
}

/** The passcode first; then a tap of its own, which the system needs before it shows its face prompt. */
export function FaceSheet({ onClose }: { onClose: () => void }) {
  const [pass, setPass] = useState('');
  const [next, setNext] = useState<(() => Promise<void>) | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const check = async (): Promise<void> => {
    try {
      const step = await prepareFace(pass);
      setNext(() => step);
      setProblem(null);
    } catch {
      setProblem('رمز درست نیست.');
    }
  };
  const finish = async (): Promise<void> => {
    try {
      await next!();
      onClose();
      say(`از این به بعد با ${faceName} باز می‌شود`);
    } catch {
      setProblem('این دستگاه اجازه نداد. همان رمز را بزن.');
    }
  };
  return (
    <Sheet tall title={`باز شدن با ${faceName}`} about="face" onClose={onClose}>
      {next ? (
        <>
          <p className="ask">رمز درست بود. حالا خودِ دستگاه از تو می‌خواهد نشانش بدهی.</p>
          <button type="button" className="main wide" onClick={() => void finish()}><Icon name="face" size={20} />فعال کن</button>
        </>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); void check(); }}>
          <PassName />
          <PassField label="اول رمزِ برنامه را بزن" value={pass} onChange={setPass} first />
          <button type="submit" className="main wide">ادامه</button>
        </form>
      )}
      {problem && <p className="hint warn" role="alert">{problem}</p>}
    </Sheet>
  );
}

function FilePassSheet({ text, onClose }: { text: string; onClose: () => void }) {
  const [pass, setPass] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <Sheet tall title="رمزِ این فایل" about="filePass" onClose={onClose}>
      <form onSubmit={(e) => {
        e.preventDefault();
        if (busy) return;
        setBusy(true);
        void bringIn(text, pass).then((r) => { onClose(); say(newsOf(r)); }, (x) => { setBusy(false); setProblem(fileProblem(x)); });
      }}>
        <p className="soft">این فایل مالِ یک شروعِ جداست. رمزِ همان دستگاه را بزن. بعد از یکی شدن نگاه کن حسابی دو بار نیامده باشد.</p>
        <PassName />
        <PassField label="رمزِ فایل" value={pass} onChange={setPass} first />
        {problem && <p className="hint warn" role="alert">{problem}</p>}
        <button type="submit" className="main wide" disabled={busy || !pass}>{busy ? 'کمی صبر کن…' : 'باز کن'}</button>
      </form>
    </Sheet>
  );
}

function WipeSheet({ onClose }: { onClose: () => void }) {
  const [typed, setTyped] = useState('');
  return (
    <Sheet tall title="پاک کردنِ همه‌چیز" about="wipe" onClose={onClose}>
      <p className="ask small">هر چه روی همین دستگاه نوشته‌ای پاک می‌شود و برنمی‌گردد. فایل‌های پشتیبان می‌مانند.</p>
      <label className="field"><span>برای مطمئن شدن بنویس: پاک کن</span><input value={typed} onChange={(e) => setTyped(e.target.value)} /></label>
      <button type="button" className="main wide danger" disabled={typed.trim() !== 'پاک کن'} onClick={() => { onClose(); void wipe(); }}>همه را پاک کن</button>
    </Sheet>
  );
}

/** Of the settings, one that takes a sheet. */
export function SettingsSheet({ of }: { of: Extract<SheetState, { kind: 'pass' | 'face' | 'wipe' | 'file' }> }) {
  switch (of.kind) {
    case 'pass': return <PassSheet onClose={closeSheet} />;
    case 'face': return <FaceSheet onClose={closeSheet} />;
    case 'wipe': return <WipeSheet onClose={closeSheet} />;
    case 'file': return <FilePassSheet text={of.text} onClose={closeSheet} />;
  }
}

export const fileProblem = (e: unknown): string =>
  e instanceof WrongPass ? 'رمز درست نیست.'
    : e instanceof BadFile ? (e.newer ? 'این فایل با نسخه‌ی تازه‌ترِ برنامه ساخته شده. اول همین برنامه را به‌روز کن.' : 'این فایل مالِ این برنامه نیست یا ناقص رسیده.')
      : 'فایل باز نشد. یک بارِ دیگر امتحان کن.';
const newsOf = (r: { added: number; changed: number; lost: number }): string =>
  `${r.added || r.changed ? `${fa(r.added)} چیزِ تازه آمد و ${fa(r.changed)} مورد به‌روز شد` : 'چیزِ تازه‌ای در فایل نبود؛ داده‌ها یکی است'}${r.lost ? `؛ ${fa(r.lost)} مورد خراب بود و نیامد` : ''}`;

export const InstallSteps = () => (
  <ol className="how">
    <li>برنامه را در مرورگرِ سافاری باز کن.</li>
    <li>دکمه‌ی اشتراک‌گذاری را بزن: مربعی با فلشِ رو به بالا. اگر پیدایش نکردی، دکمه‌ی کنارِ آدرس را بزن، بعد: <bdi>Share</bdi></li>
    <li>این گزینه را بزن: <bdi>Add to Home Screen</bdi><br />اگر نبود، اول این را: <bdi>View More</bdi></li>
    <li>آخرش بالای صفحه این را بزن: <bdi>Add</bdi></li>
    <li>از این به بعد از روی همان آیکون بازش کن، نه از سافاری.</li>
  </ol>
);

export function Settings() {
  const { face, prefs, sample, records } = useStore((s) => s);
  const [canFace, setCanFace] = useState(false);
  const [code, setCode] = useState('');
  const install = useInstall();
  useEffect(() => void canUseFace().then(setCanFace), []);
  useEffect(() => {
    let stale = false;
    void checkCode([...records.values()]).then((c) => stale || setCode(c));
    return () => { stale = true; };
  }, [records]);

  if (sample) {
    return (
      <div className="page narrow">
        <header className="page-head"><h1>تنظیمات</h1></header>
        <p className="ask small">این‌ها نمونه است و جایی ذخیره نمی‌شود. تنظیمات بعد از شروعِ واقعی می‌آید.</p>
        <button type="button" className="main" onClick={leaveSample}>شروع با عددهای خودم</button>
        <NotesGroup />
        <SmsGroup />
      </div>
    );
  }

  const backup = async (): Promise<void> => {
    const how = await giveFile(new File([await backupText()], `jib-${now().day}.json`, { type: 'application/json' }));
    if (how === 'again') return say('گوشی قبول نکرد. یک بارِ دیگر «بساز» را بزن.', { warn: true });
    if (how === 'no') return;
    say('پشتیبان ساخته شد');
    // The file is there. When only the day of it cannot be kept, there is nothing to worry about.
    await setPrefs({ lastBackup: Date.now() }, true).catch(() => {});
  };
  const bring = async (): Promise<void> => {
    const text = await takeFile();
    if (text === null) return;
    try {
      say(newsOf(await bringIn(text)));
    } catch (e) {
      if (e instanceof WrongPass) openSheet({ kind: 'file', text });
      else say(fileProblem(e), { warn: true });
    }
  };
  const days = prefs.lastBackup === null ? null : Math.floor((Date.now() - prefs.lastBackup) / DAY);

  return (
    <div className="page halves">
      <header className="page-head"><h1>تنظیمات</h1></header>

      <div className="column">
        <section className="paper group">
          <header><Title of="backup">پشتیبان و دستگاهِ دیگر</Title></header>
          <Item icon="save" title="ساختنِ فایلِ پشتیبان" note={days === null ? 'هنوز نگرفته‌ای' : days === 0 ? 'امروز گرفته‌ای' : `${fa(days)} روز پیش گرفته‌ای`}>
            <button type="button" className="plain" onClick={() => void backup()}>بساز</button>
          </Item>
          <Item icon="file" title="باز کردنِ یک فایل" note="با همین داده یکی می‌شود؛ چیزی پاک نمی‌شود.">
            <button type="button" className="plain" onClick={() => void bring()}>باز کن</button>
          </Item>
          <Item icon="check" title="کدِ داده‌ی این دستگاه" note="اگر روی گوشی و لپ‌تاپ یکی بود، داده‌هایشان یکی است."><strong className="code">{fa(code)}</strong></Item>
          <details className="more">
            <summary>چطور گوشی و لپ‌تاپ را یکی کنم؟</summary>
            <ol className="how">
              <li>روی دستگاهی که تازه‌تر است فایل بساز و برای خودت بفرست.</li>
              <li>روی آن یکی همین‌جا بازش کن.</li>
              <li>اگر روی هر دو چیزی نوشته‌ای، یک فایل هم از دومی برای اولی ببر. بعد کدِ هر دو یکی می‌شود.</li>
            </ol>
          </details>
        </section>

        <SmsGroup />
      </div>

      <div className="column">
        <section className="paper group">
          <header><Title of="lock">قفل</Title><button type="button" className="link" onClick={() => lock(true)}>الان قفل کن</button></header>
          {canFace && (
            <Item icon="face" title={`باز شدن با ${faceName}`} note={face ? 'روشن است' : 'به‌جای زدنِ رمز'}>
              <button type="button" className="plain" onClick={() => (face ? void forgetFace() : openSheet({ kind: 'face' }))}>{face ? 'خاموش کن' : 'روشن کن'}</button>
            </Item>
          )}
          <Item icon="clock" title="قفلِ خودکار">
            <span className="pick">
              <select aria-label="قفلِ خودکار" value={prefs.lockAfter} onChange={(e) => choose({ lockAfter: Number(e.target.value) })}>
                <option value={0}>همان لحظه</option><option value={1}>بعد از ۱ دقیقه</option><option value={5}>بعد از ۵ دقیقه</option><option value={15}>بعد از ۱۵ دقیقه</option>
              </select>
              <Icon name="next" size={16} />
            </span>
          </Item>
          <Item icon="lock" title="رمز" note="راهِ برگشت ندارد؛ در برنامه‌ی رمزهای گوشی نگهش دار.">
            <button type="button" className="plain" onClick={() => openSheet({ kind: 'pass' })}>عوض کن</button>
          </Item>
        </section>

        {!isInstalled && (
          <section className="paper group">
            <header><Title of="install">نصب</Title></header>
            {install ? <Item icon="laptop" title="نصب روی ویندوز" note="مثلِ یک برنامه‌ی معمولی باز می‌شود."><button type="button" className="plain" onClick={install}>نصب کن</button></Item>
              : isApple ? <InstallSteps /> : <p className="soft">در مرورگرِ اج از منوی بالا نصبِ همین سایت به‌عنوانِ برنامه را بزن.</p>}
          </section>
        )}

        <NotesGroup />

        <section className="paper group">
          <header><Title of="version">درباره</Title></header>
          <Item icon="phone" title={`جیب، نسخه‌ی ${fa(__VERSION__)}`} note="همه‌چیز فقط روی همین دستگاه است. برنامه چیزی به جایی نمی‌فرستد." />
          <Item icon="trash" title="پاک کردنِ همه‌چیز"><button type="button" className="plain danger" onClick={() => openSheet({ kind: 'wipe' })}>پاک کن</button></Item>
        </section>
      </div>
    </div>
  );
}
