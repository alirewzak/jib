import { type CSSProperties, useState } from 'react';
import { balances } from '../core/ledger.ts';
import { type Account, BANKS, CASH_ID } from '../core/model.ts';
import { type Rial, toman } from '../core/money.ts';
import { now } from '../core/shamsi.ts';
import { Icon, Money, MoneyInput, Patch, Secret, Sheet } from './parts.tsx';
import { addAccount, addTxn, change, useData } from './store.ts';
import { closeSheet, openSheet, say, useSave } from './ui.ts';

export function AccountsPage() {
  const data = useData();
  const money = balances(data.accounts, data.txns);
  const on = data.accounts.filter((a) => a.active);
  const off = data.accounts.filter((a) => !a.active);
  return (
    <div className="page narrow">
      <header className="page-head"><h1>حساب‌ها</h1></header>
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
        <section className="receipt"><header><h2>کنار گذاشته</h2></header>{off.map((a) => (
          <button type="button" key={a.id} className="row" onClick={() => openSheet({ kind: 'account', id: a.id })}>
            <Patch icon="bank" /><span className="row-main"><b>{a.name}</b></span><span className="row-end"><Secret><Money rial={money.get(a.id)!} /></Secret></span>
          </button>
        ))}</section>
      )}
      <p className="soft">اگر عددی با بانک نمی‌خواند، روی همان کارت بزن و عددِ واقعی را بنویس. چند روز ننوشته باشی هم همین کافی است.</p>
      <div className="buttons"><button type="button" className="plain" onClick={() => openSheet({ kind: 'account' })}><Icon name="plus" size={19} />حسابِ تازه</button></div>
    </div>
  );
}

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
  const saving = useSave();
  const save = (): void => {
    if (!name.trim()) return setAsked(true);
    saving(async () => {
      await addAccount(name.trim(), amount ?? 0);
      say(`حسابِ ${name.trim()} اضافه شد`);
    });
  };
  return (
    <Sheet tall title="حسابِ تازه" onClose={closeSheet} foot={<button type="button" className="main" onClick={save}>اضافه کن</button>}>
      <div className="banks">{BANKS.map((b) => <button type="button" key={b} onClick={() => setName(nextName(b, data.accounts.map((a) => a.name)))}>{b}</button>)}</div>
      <label className="field"><span>اسمِ حساب</span><input value={name} maxLength={30} onChange={(e) => setName(e.target.value)} /></label>
      {asked && !name.trim() && <p className="hint warn">اسمِ حساب را بنویس یا یک بانک را بزن.</p>}
      <MoneyInput label="الان چقدر در آن است؟" value={amount} onChange={setAmount} />
    </Sheet>
  );
}

function OldAccount({ account }: { account: Account }) {
  const data = useData();
  const [written] = useState(() => balances(data.accounts, data.txns).get(account.id)!);
  const [name, setName] = useState(account.name);
  const [real, setReal] = useState<Rial | null>(Math.max(0, written));
  const [mistake, setMistake] = useState(false);
  const [active, setActive] = useState(account.active);
  const used = data.txns.some((t) => t.accountId === account.id || t.toId === account.id);
  const gap = real === null || real === Math.max(0, written) ? 0 : real - written;

  const saving = useSave();
  const save = async (): Promise<void> => {
    const at = now();
    const patch: Partial<Account> = { name: name.trim() || account.name, active };
    if (gap && mistake) patch.opening = account.opening + gap;
    await change<Account>([account, patch]);
    if (gap && !mistake) {
      await addTxn({ kind: gap < 0 ? 'out' : 'in', accountId: account.id, amount: Math.abs(gap), day: at.day, time: at.time, note: 'فاصله با عددِ واقعی' });
      say(gap < 0 ? 'یک خرجِ بی‌نام نوشتم؛ هر وقت یادت آمد اسمش را بگو' : 'یک واریزِ بی‌نام نوشتم؛ هر وقت یادت آمد اسمش را بگو');
    } else say('تغییر ذخیره شد');
  };
  const remove = async (): Promise<void> => {
    await change<Account>([account, { deleted: true }]);
    say('حساب پاک شد', { undo: () => void change<Account>([account, { deleted: undefined }]) });
  };

  return (
    <Sheet tall title={account.name} onClose={closeSheet} foot={
      <>
        {!used && <button type="button" className="plain danger" onClick={() => saving(remove)}><Icon name="trash" size={19} />پاک کن</button>}
        <button type="button" className="main" onClick={() => saving(save)}>ذخیره</button>
      </>
    }>
      <MoneyInput label="الان واقعاً چقدر در این حساب است؟" value={real} onChange={setReal} />
      {gap !== 0 && (
        <fieldset className="why">
          <legend>{toman(Math.abs(gap))} تومان {gap < 0 ? 'کمتر' : 'بیشتر'} از چیزی است که نوشته شده. چرا؟</legend>
          <label className="check"><input type="radio" name="why" checked={!mistake} onChange={() => setMistake(false)} /><span>{gap < 0 ? 'خرجی را ننوشته‌ام' : 'پولی آمده که ننوشته‌ام'}<small>یک موردِ بی‌نام می‌نویسم تا بعداً اسمش را بگویی.</small></span></label>
          <label className="check"><input type="radio" name="why" checked={mistake} onChange={() => setMistake(true)} /><span>عددِ روزِ اول را اشتباه نوشته بودم<small>همان عددِ اول درست می‌شود و خرجی اضافه نمی‌شود.</small></span></label>
        </fieldset>
      )}
      <label className="field"><span>اسم</span><input value={name} maxLength={30} onChange={(e) => setName(e.target.value)} /></label>
      <label className="check"><input type="checkbox" checked={!active} onChange={(e) => setActive(!e.target.checked)} />
        <span>دیگر از این حساب استفاده نمی‌کنم<small>پولش در جمع حساب نمی‌شود و موقعِ ثبت نشانش نمی‌دهم.</small></span></label>
    </Sheet>
  );
}

export function AccountSheet({ id }: { id?: string | undefined }) {
  const account = useData().accounts.find((a) => a.id === id);
  return account ? <OldAccount account={account} /> : <NewAccount />;
}

