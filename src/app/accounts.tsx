import { type CSSProperties, useState } from 'react';
import { fa } from '../core/digits.ts';
import { balances } from '../core/ledger.ts';
import { type Account, BANKS, CASH_ID, type Feed } from '../core/model.ts';
import { type Rial, toman } from '../core/money.ts';
import { dayLabel, now, sooner } from '../core/shamsi.ts';
import { type Told, toldOf } from '../core/sms.ts';
import { hasHour } from '../core/typed.ts';
import { Groups } from './group.tsx';
import { Title } from './info.tsx';
import { Icon, Money, MoneyInput, Patch, Secret } from './parts.tsx';
import { Sheet, useChanged } from './sheet.tsx';
import { addAccount, change, correctAccount, type Data, useData, useStore } from './store.ts';
import { closeSheet, openSheet, say, useSave } from './ui.ts';

export function AccountsPage() {
  const data = useData();
  const money = balances(data.accounts, data.txns);
  const on = data.accounts.filter((a) => a.active);
  const off = data.accounts.filter((a) => !a.active);
  return (
    <div className="page halves">
      <header className="page-head"><Title of="accounts" as="h1">حساب‌ها</Title></header>
      <div className="column">
        {/* Bank cards standing in the pocket, each one a little lower than the one behind it. */}
        <div className="wallet">
          {on.map((a, i) => (
            <button type="button" key={a.id} className={a.id === CASH_ID ? 'card cash' : 'card'} data-look={i % 6} style={{ '--n': i } as CSSProperties} onClick={() => openSheet({ kind: 'account', id: a.id })}>
              <Icon name={a.id === CASH_ID ? 'wallet' : 'bank'} size={20} /><b>{a.name}</b><span><Secret><Money rial={money.get(a.id)!} /></Secret></span>
            </button>
          ))}
          <div className="wallet-front">
            <svg viewBox="0 0 360 120" preserveAspectRatio="none" aria-hidden="true">
              <path d="M0 14C0 5 5 0 14 0h332c9 0 14 5 14 14v72c0 10-5 16-15 19-48 10-100 15-165 15S63 115 15 105C5 102 0 96 0 86z" fill="#2f66ae" />
              <path d="M0 14C0 5 5 0 14 0h332c9 0 14 5 14 14v14H0z" fill="#24538f" />
              <path className="stitch" d="M14 14h332M14 42v42c0 6 3 9 9 10 46 9 96 14 157 14s111-5 157-14c6-1 9-4 9-10V42" />
            </svg>
            <p><strong><Secret><Money rial={on.reduce((sum, a) => sum + money.get(a.id)!, 0)} /></Secret></strong><small>تومان روی هم</small></p>
          </div>
        </div>
        {off.length > 0 && (
          <section className="receipt"><header><Title of="off">کنار گذاشته</Title></header>{off.map((a) => (
            <button type="button" key={a.id} className="row" onClick={() => openSheet({ kind: 'account', id: a.id })}>
              <Patch icon="bank" /><span className="row-main"><b>{a.name}</b></span><span className="row-end"><Secret><Money rial={money.get(a.id)!} /></Secret></span>
            </button>
          ))}</section>
        )}
        <p className="soft">اگر عددی با بانک نمی‌خواند، روی همان کارت بزن و عددِ واقعی را بنویس. چند روز ننوشته باشی هم همین کافی است.</p>
        <div className="buttons"><button type="button" className="plain" onClick={() => openSheet({ kind: 'account' })}><Icon name="plus" size={20} />حسابِ تازه</button></div>
      </div>
      <Groups />
    </div>
  );
}

/** What the bank said last. A number that the user typed in knows better, also when nothing was missing then. */
export const toldIn = (account: Account, data: Data): Told | null => toldOf(account, [...data.txns, ...data.typed.filter((t) => t.deleted)]);

/** "ملی", then "ملی ۲" for a second account in the same bank. */
export function nextName(bank: string, taken: readonly string[]): string {
  if (!taken.includes(bank)) return bank;
  let n = 2;
  while (taken.includes(`${bank} ${n.toLocaleString('fa-IR')}`)) n++;
  return `${bank} ${n.toLocaleString('fa-IR')}`;
}

function NewAccount() {
  const data = useData();
  const [name, setName] = useState('');
  const [amount, setAmount] = useState<Rial | null>(null);
  const [asked, setAsked] = useState(false);
  const changed = useChanged(name.trim(), amount);
  const saving = useSave();
  const save = (): void => {
    if (!name.trim()) return setAsked(true);
    saving(async () => {
      await addAccount(name.trim(), amount ?? 0);
      say(`حسابِ ${name.trim()} اضافه شد`);
    });
  };
  return (
    <Sheet tall title="حسابِ تازه" about="newAccount" onClose={closeSheet} unsaved={changed && 'new'} foot={<button type="button" className="main" onClick={save}>اضافه کن</button>}>
      <div className="banks">{BANKS.map((b) => <button type="button" key={b} onClick={() => setName(nextName(b, data.accounts.map((a) => a.name)))}>{b}</button>)}</div>
      <label className="field"><span>اسمِ حساب</span><input value={name} maxLength={30} onChange={(e) => setName(e.target.value)} /></label>
      {asked && !name.trim() && <p className="hint warn">اسمِ حساب را بنویس یا یک بانک را بزن.</p>}
      <MoneyInput label="الان چقدر در آن است؟" value={amount} onChange={setAmount} />
    </Sheet>
  );
}

function OldAccount({ account, told }: { account: Account; told: boolean }) {
  const data = useData();
  const today = useStore((s) => s.today);
  // Something may still be taken back while the sheet is open. What has just been saved stays on it while it leaves.
  const live = { written: balances(data.accounts, data.txns).get(account.id)!, bank: told ? toldIn(account, data) : null };
  const [saved, setSaved] = useState<typeof live | null>(null);
  /** `bank` is what the bank said last, when that is why the sheet was opened. */
  const { written, bank } = saved ?? live;
  const [name, setName] = useState(account.name);
  /** Nobody types in less than nothing. An account that is below it starts with an empty field. */
  const start = written + (bank ? bank.bank - bank.book : 0);
  const [typed, setTyped] = useState<Rial | null>();
  const real = typed === undefined ? (start < 0 ? null : start) : typed;
  const [mistake, setMistake] = useState(false);
  const [active, setActive] = useState(account.active);
  const changed = useChanged(name.trim(), typed === undefined || typed === start ? null : `${typed}`, mistake, active);
  const used = data.txns.some((t) => t.accountId === account.id || t.toId === account.id);
  const gap = real === null ? 0 : real - written;
  /** Without any account in use nothing could be written down any more. */
  const only = account.active && !data.accounts.some((a) => a.active && a.id !== account.id);

  const saving = useSave();
  const save = async (): Promise<void> => {
    // What the bank was missing happened before the message that shows it. The rest has come since then.
    const first = bank && gap ? bank.bank - bank.book : gap;
    const patch: Partial<Account> = { name: name.trim() || account.name, active };
    if (mistake) patch.opening = account.opening + first;
    /** Not what the bank says, but what stood here already. That ends the question. */
    const isRight = bank !== null && real !== null && !gap;
    const items = [{ by: mistake ? 0 : first, at: bank ? sooner(bank.since, account.openedAt) : now() }, { by: gap - first, at: now() }].filter((x, i) => x.by || (i && isRight));
    setSaved(live);
    await correctAccount(account, patch, items).catch((e) => {
      setSaved(null);
      throw e;
    });
    say(items.length > 1 ? 'دو موردِ بی‌نام نوشتم؛ هر وقت یادت آمد اسمشان را بگو'
      : !items[0]?.by ? (isRight ? 'باشد؛ همین عدد درست است' : 'تغییر ذخیره شد') : items[0].by < 0 ? 'یک خرجِ بی‌نام نوشتم؛ هر وقت یادت آمد اسمش را بگو' : 'یک واریزِ بی‌نام نوشتم؛ هر وقت یادت آمد اسمش را بگو');
  };
  const feeds = data.feeds.filter((f) => f.accountId === account.id);
  const remove = async (): Promise<void> => {
    const all = (deleted: true | undefined) => [account, ...feeds].map((r): [Account | Feed, Partial<Account | Feed>] => [r, { deleted }]);
    await change<Account | Feed>(...all(true));
    say('حساب پاک شد', { undo: () => void change<Account | Feed>(...all(undefined)) });
  };

  return (
    <Sheet tall title={account.name} about="account" onClose={closeSheet} unsaved={changed && 'change'} foot={
      <>
        {!used && !only && <button type="button" className="plain danger" onClick={() => saving(remove)}><Icon name="trash" size={20} />پاک کن</button>}
        <button type="button" className="main" onClick={() => saving(save)}>ذخیره</button>
      </>
    }>
      {bank && <p className="ask small">آخرین پیامک {dayLabel(bank.day, today)}{hasHour(bank) && `، ساعتِ ${fa(bank.time)}`} می‌گوید {toman(bank.bank)} تومان مانده بود؛ این‌جا {toman(bank.book)} تومان نوشته شده بود.</p>}
      <MoneyInput label="الان واقعاً چقدر در این حساب است؟" value={real} onChange={setTyped} placeholder={written < 0 ? toman(written) : '۰'} />
      {written < 0 && real === null && <p className="hint">این‌جا {toman(-written)} تومان کمتر از صفر نوشته شده. عددِ واقعی را بنویس تا درست شود؛ اگر حساب خالی است، صفر.</p>}
      {gap !== 0 && (
        <fieldset className="why">
          <legend>{toman(Math.abs(gap))} تومان {gap < 0 ? 'کمتر' : 'بیشتر'} از چیزی است که نوشته شده. چرا؟</legend>
          <label className="check"><input type="radio" name="why" checked={!mistake} onChange={() => setMistake(false)} /><span>{gap < 0 ? 'خرجی را ننوشته‌ام' : 'پولی آمده که ننوشته‌ام'}<small>یک موردِ بی‌نام می‌نویسم تا بعداً اسمش را بگویی.</small></span></label>
          <label className="check"><input type="radio" name="why" checked={mistake} onChange={() => setMistake(true)} /><span>عددِ روزِ اول را اشتباه نوشته بودم<small>همان عددِ اول درست می‌شود و خرجی اضافه نمی‌شود.</small></span></label>
        </fieldset>
      )}
      <label className="field"><span>اسم</span><input value={name} maxLength={30} onChange={(e) => setName(e.target.value)} /></label>
      {only ? <p className="hint">این تنها حسابی است که داری؛ برای کنار گذاشتنش اول یکی دیگر بساز.</p> : (
        <label className="check"><input type="checkbox" checked={!active} onChange={(e) => setActive(!e.target.checked)} />
          <span>دیگر از این حساب استفاده نمی‌کنم<small>پولش در جمع حساب نمی‌شود و موقعِ ثبت نشانش نمی‌دهم.</small></span></label>
      )}
    </Sheet>
  );
}

export function AccountSheet({ id, told = false }: { id?: string | undefined; told?: boolean | undefined }) {
  const account = useData().accounts.find((a) => a.id === id);
  return account ? <OldAccount account={account} told={told} /> : <NewAccount />;
}

