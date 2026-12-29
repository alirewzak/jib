import { type ClipboardEvent, useEffect, useRef, useState } from 'react';
import { fa } from '../core/digits.ts';
import { dayLabel, now } from '../core/shamsi.ts';
import type { Bytes } from '../vault/crypto.ts';
import type { Note, Shot } from '../vault/notes.ts';
import { Title } from './info.tsx';
import { dropNote, factsNow, keepNote, markGiven, notes, pictureNow, readNotes } from './notes.ts';
import { Icon, Item, Kinds, Patch } from './parts.tsx';
import { drawSmall, readPicture } from './pictures.ts';
import { giveFile, isApple } from './platform.ts';
import { placeName, reportOf } from './report.ts';
import { Sheet, useChanged } from './sheet.tsx';
import { noteKey, useStore } from './store.ts';
import { closeNote, type NoteStart, openNote, say, useSave } from './ui.ts';

const KINDS: readonly [Note['kind'], string][] = [['problem', 'مشکل'], ['idea', 'ایده']];
const PICTURE = { problem: 'bug', idea: 'bulb' } as const;
const ASK = {
  problem: { label: 'چه شد؟', like: 'چه کار کردی و چه شد؟\nنمونه: دکمه‌ی زرد را زدم و صفحه پرید.' },
  idea: { label: 'ایده‌ات چیست؟', like: 'چه چیزی کم است، یا چه چیزی بهتر می‌شود؟' },
} as const;
const MOST = 8;
const HEIGHT = 112;

function Small({ shot, bytes, n, onDrop }: { shot: Shot; bytes: Bytes | undefined; n: number; onDrop: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    void (async () => {
      const own = bytes ?? await pictureNow(shot.id);
      if (own && ref.current) await drawSmall(ref.current, own, HEIGHT * Math.min(3, devicePixelRatio));
    })().catch(() => { /* its place stays empty */ });
  }, []);
  return (
    <span className="shot">
      <canvas ref={ref} role="img" aria-label={`عکسِ ${fa(n)}`} style={{ aspectRatio: `${shot.width} / ${shot.height}` }} />
      <button type="button" aria-label={`برداشتنِ عکسِ ${fa(n)}`} onClick={onDrop}><span><Icon name="x" size={14} /></span></button>
    </span>
  );
}

/** Something that went wrong in the app, or an idea for it: a few words, and pictures of the screen. */
export function NoteSheet({ id, place }: NoteStart) {
  const [old] = useState(() => notes.get().find((n) => n.id === id));
  // As things stood when the sheet was opened, before anything was typed here.
  const [facts] = useState(() => old?.facts ?? factsNow());
  const [kind, setKind] = useState<Note['kind']>(old?.kind ?? 'problem');
  const [text, setText] = useState(old?.text ?? '');
  const [pictures, setPictures] = useState<readonly Shot[]>(old?.pictures ?? []);
  const [missed, setMissed] = useState(0);
  const changed = useChanged(text.trim(), pictures.map((p) => p.id), old && kind);
  const saving = useSave();
  const field = useRef<HTMLTextAreaElement>(null);
  const added = useRef(new Map<string, Bytes>());
  const latest = useRef(pictures);
  /** Words may still be typed while a picture is being read. */
  const said = useRef({ text, kind });
  useEffect(() => void (said.current = { text, kind }), [text, kind]);
  /** Large pictures take a moment. Saving waits for them. */
  const reading = useRef(Promise.resolve());

  const show = (next: readonly Shot[]): void => {
    latest.current = next;
    setPictures(next);
  };
  const take = (files: readonly File[]): void => {
    for (const file of files) {
      reading.current = reading.current.then(async () => {
        if (latest.current.length >= MOST) return say(`بیشتر از ${fa(MOST)} عکس جا نمی‌شود؛ بقیه را در یکی دیگر بگذار.`, { warn: true });
        const { bytes, width, height } = await readPicture(file);
        const shot = { id: crypto.randomUUID(), width, height };
        added.current.set(shot.id, bytes);
        show([...latest.current, shot]);
      }).catch(() => say('این عکس باز نشد.', { warn: true }));
    }
  };
  const paste = (e: ClipboardEvent): void => {
    const files = [...e.clipboardData.files].filter((f) => f.type.startsWith('image/'));
    if (!files.length) return;
    e.preventDefault();
    take(files);
  };

  const save = (): void => saving(async () => {
    const key = noteKey();
    await reading.current;
    const { text, kind } = said.current;
    if (!text.trim() && !latest.current.length) {
      setMissed((n) => n + 1);
      field.current!.focus({ preventScroll: true });
      throw new Error('nothing to save');
    }
    const { given: _, ...before }: Partial<Note> & Pick<Note, 'id' | 'at' | 'facts'> = old ?? { id: crypto.randomUUID(), at: Date.now(), facts, ...(place ? { place } : {}) };
    const gone = (old?.pictures ?? []).filter((p) => !latest.current.includes(p)).map((p) => p.id);
    const fresh = new Map([...added.current].filter(([one]) => latest.current.some((p) => p.id === one)));
    await keepNote({ ...before, kind, text: text.trim(), pictures: latest.current }, fresh, gone, key);
    say(old ? 'تغییر ذخیره شد' : 'ثبت شد؛ فایلش در تنظیمات است', { icon: PICTURE[kind] });
    return closeNote;
  });
  const drop = (note: Note): void => saving(async () => {
    const had = await dropNote(note);
    say('پاک شد', { icon: 'trash', undo: () => void keepNote(note, had).catch(() => {}) });
    return closeNote;
  });
  const about = placeName(old ? old.place : place);

  return (
    <Sheet tall over title={old ? 'ویرایش' : 'یک مشکل یا ایده'} about="note" onClose={closeNote} unsaved={changed && (old ? 'change' : 'new')} foot={
      <>
        {old && <button type="button" className="plain danger" onClick={() => drop(old)}><Icon name="trash" size={20} />پاک کن</button>}
        <button type="button" className="main" onClick={save}>{old ? 'ذخیره' : 'ثبت'}</button>
      </>
    }>
      <div className="telling" onPaste={paste}>
        <Kinds label="نوع" value={kind} onPick={setKind} of={KINDS} />
        {about && <p className="soft">درباره‌ی «{about}»</p>}
        <textarea ref={field} data-first={!old || undefined} aria-label={ASK[kind].label} placeholder={ASK[kind].like} rows={5} maxLength={4_000} value={text} onChange={(e) => setText(e.target.value)} />
        {missed > 0 && !text.trim() && !pictures.length && <p key={missed} className="hint warn nope">چند کلمه بنویس یا یک عکس بگذار.</p>}
        <div className="shots">
          {pictures.length < MOST && (
            <label className="shot-add"><Icon name="camera" size={22} /><span>عکس بگذار</span>
              <input className="away" type="file" accept="image/*" multiple onChange={(e) => { take([...e.target.files ?? []]); e.target.value = ''; }} />
            </label>
          )}
          {pictures.map((p, i) => <Small key={p.id} shot={p} bytes={added.current.get(p.id)} n={i + 1} onDrop={() => show(pictures.filter((x) => x !== p))} />)}
        </div>
        <p className="hint">مدلِ دستگاه، نسخه‌ی برنامه و آخرین دکمه‌هایی که زدی هم کنارش می‌رود؛ بدونِ هیچ اسم و مبلغی.</p>
      </div>
    </Sheet>
  );
}

function NoteRow({ note }: { note: Note }) {
  const today = useStore((s) => s.today);
  const { day, time } = now(new Date(note.at));
  const about = [placeName(note.place), `${dayLabel(day, today)} ${fa(time)}`, note.pictures.length ? `${fa(note.pictures.length)} عکس` : ''].filter(Boolean);
  return (
    <button type="button" className="row" onClick={() => openNote({ id: note.id })}>
      <Patch icon={PICTURE[note.kind]} />
      <span className="row-main told-as"><b>{note.text || 'فقط عکس'}</b><small>{about.join('، ')}</small></span>
      <Icon name="next" size={20} />
    </button>
  );
}

/** What was not given to anybody yet, and what was. */
type Which = 'fresh' | 'old';

/** Everything that was written down about the app, and the file with it. */
export function NotesGroup() {
  const all = notes.use();
  const [busy, setBusy] = useState<Which | null>(null);
  /** A finished file that the phone did not take yet: it wants a tap of its own for it, on the same button. */
  const [ready, setReady] = useState<{ file: File; which: Which } | null>(null);
  const lists: Record<Which, readonly Note[]> = { fresh: all.filter((n) => !n.given), old: all.filter((n) => n.given) };
  const { fresh, old } = lists;
  useEffect(() => void readNotes().catch(() => {}), []);
  useEffect(() => setReady(null), [all]);

  const give = async (which: Which): Promise<void> => {
    if (busy) return;
    const key = noteKey();
    setBusy(which);
    try {
      const file = ready?.which === which ? ready.file : await reportOf(lists[which]);
      const how = await giveFile(file);
      if (how === 'again') return setReady({ file, which });
      setReady(null);
      if (how === 'no') return;
      if (which === 'fresh') await markGiven(fresh, key);
      say(which === 'old' ? 'فایل را گرفتی' : 'فایل را گرفتی؛ این موردها رفت زیرِ «قبلاً گرفته‌ای»', { icon: 'check' });
    } catch {
      say('فایل ساخته نشد. یک بارِ دیگر بزن.', { warn: true });
    } finally {
      setBusy(null);
    }
  };
  const word = (which: Which, usual: string): string => (busy === which ? 'کمی صبر کن…' : ready?.which === which ? 'آماده است؛ بگیر' : usual);

  return (
    <section className="paper group">
      <header><Title of="notes">مشکل‌ها و ایده‌ها</Title></header>
      <Item icon="note" title="چیزی دیدی یا فکری داری؟" note="بنویس و عکسش را هم بگذار.">
        <button type="button" className="plain" onClick={() => openNote({})}>بنویس</button>
      </Item>
      {fresh.map((n) => <NoteRow key={n.id} note={n} />)}
      {fresh.length > 0 && (
        <Item icon="file" title="همه در یک فایل" note={`${fa(fresh.length)} موردِ تازه`}>
          <button type="button" className="main" disabled={busy !== null} onClick={() => void give('fresh')}>{word('fresh', 'بگیر')}</button>
        </Item>
      )}
      {(fresh.length > 0 || old.length > 0) && (
        <details className="more">
          <summary>فایل را کجا بگذارم؟</summary>
          {isApple ? (
            <ol className="how">
              <li>«بگیر» را بزن تا پنجره‌ی خودِ گوشی باز شود.</li>
              <li>این را بزن: <bdi>Save to Files</bdi></li>
              <li>این‌جا را انتخاب کن: <bdi>On My iPhone</bdi></li>
              <li>بارِ اول یک پوشه‌ی تازه بساز و اسمش را بگذار: <bdi>Jib</bdi></li>
              <li>آخرش این را بزن: <bdi>Save</bdi></li>
            </ol>
          ) : <p className="soft">فایل در پوشه‌ی دانلودهای همین دستگاه می‌نشیند. از همان‌جا بفرستش.</p>}
        </details>
      )}
      {old.length > 0 && (
        <details className="more">
          <summary>قبلاً گرفته‌ای ({fa(old.length)})</summary>
          {old.map((n) => <NoteRow key={n.id} note={n} />)}
          <button type="button" className="link" disabled={busy !== null} onClick={() => void give('old')}>{word('old', 'این‌ها را دوباره بگیر')}</button>
        </details>
      )}
    </section>
  );
}
