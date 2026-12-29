import { fa } from '../core/digits.ts';
import { type PdfPage, pdfOf } from '../core/pdf.ts';
import { now } from '../core/shamsi.ts';
import { wrap } from '../core/wrap.ts';
import { encode } from '../vault/crypto.ts';
import type { Note } from '../vault/notes.ts';
import { ABOUT, type About } from './about.ts';
import { pictureNow } from './notes.ts';
import { canvasOf, jpegOf } from './pictures.ts';

/* A sheet of A4, sharp enough to be read on a screen and on paper. */
const WIDTH = 1240;
const HEIGHT = 1754;
const EDGE = 96;
const RIGHT = WIDTH - EDGE;
const SIZE = 33;
const LINE = 60;
const INK = '#14233a';
const SOFT = '#4d5f77';
const LOOK = { problem: { name: 'مشکل', colour: '#c4344a' }, idea: { name: 'ایده', colour: '#a37a00' } } as const;

export const placeName = (place: string | undefined): string | undefined => (place ? (ABOUT as Record<string, About>)[place]?.name : undefined);
const dateOf = (at: number): string => {
  const { day, time } = now(new Date(at));
  return `${fa(day.replaceAll('-', '/'))}، ${fa(time)}`;
};

/** For whoever repairs the app: the plain facts, in letters that every reader can copy. */
const factsOf = (note: Note, n: number): string[] => [
  `#${n} ${note.kind}, about: ${note.place ?? 'the whole app'}, written ${new Date(note.at).toISOString()}, pictures: ${note.pictures.length}`,
  `app: ${note.facts.app}`, `device: ${note.facts.device}`, `view: ${note.facts.view}`, `counts: ${note.facts.counts}`, 'what happened before:',
  ...note.facts.trail.map((line) => `  ${line}`), '',
];

/**
 * All of them in one file that a phone can show and a person can read: the words, after them their pictures, and at the end
 * the plain facts. The same is attached to it once more as data.
 */
export async function reportOf(list: readonly Note[]): Promise<File> {
  const notes = [...list].sort((a, b) => a.at - b.at);
  await Promise.all(['400 33px Vazirmatn', '700 33px Vazirmatn', '800 70px Jib'].map((font) => document.fonts.load(font, 'جیب۱')));

  const pages: PdfPage[] = [];
  let [canvas, pen] = canvasOf(WIDTH, HEIGHT);
  let y = EDGE;
  const write = (text: string, x: number, { size = SIZE, weight = 400, colour = INK, font = 'Vazirmatn', align = 'right' as CanvasTextAlign } = {}): number => {
    pen.direction = 'rtl';
    pen.textBaseline = 'alphabetic';
    pen.textAlign = align;
    pen.font = `${weight} ${size}px ${font}, sans-serif`;
    pen.fillStyle = colour;
    pen.fillText(text, x, y);
    return pen.measureText(text).width;
  };
  const turn = async (): Promise<void> => {
    pages.push({ jpeg: await jpegOf(canvas, 0.9), width: WIDTH, height: HEIGHT });
    [canvas, pen] = canvasOf(WIDTH, HEIGHT);
    y = EDGE;
  };
  /** Goes on with the next page when this much does not fit any more. */
  const need = async (height: number): Promise<void> => { if (y + height > HEIGHT - EDGE) await turn(); };

  y += 40;
  const title = write('جیب', RIGHT, { size: 70, weight: 800, font: 'Jib' });
  write('مشکل‌ها و ایده‌ها', RIGHT - title - 30, { size: 38, weight: 700 });
  write(dateOf(Date.now()), EDGE, { size: 28, colour: SOFT, align: 'left' });
  y += 60;

  for (const [i, note] of notes.entries()) {
    if (y === EDGE) y += 30;
    await need(LINE * 4);
    const { name, colour } = LOOK[note.kind];
    pen.fillStyle = '#d3dfee';
    pen.fillRect(EDGE, y, WIDTH - 2 * EDGE, 2);
    y += 74;
    pen.fillStyle = colour;
    pen.beginPath();
    pen.arc(RIGHT - 30, y - 12, 30, 0, 2 * Math.PI);
    pen.fill();
    write(fa(i + 1), RIGHT - 30, { weight: 700, colour: '#fff', align: 'center' });
    const kind = write(name, RIGHT - 80, { size: 38, weight: 700, colour });
    const place = placeName(note.place);
    if (place) write(`در بخشِ «${place}»`, RIGHT - 80 - kind - 24, { size: 30, colour: SOFT });
    write(dateOf(note.at), EDGE, { size: 28, colour: SOFT, align: 'left' });
    y += 72;

    pen.font = `400 ${SIZE}px Vazirmatn, sans-serif`;
    pen.direction = 'rtl';
    for (const line of note.text ? wrap(note.text, WIDTH - 2 * EDGE, (t) => pen.measureText(t).width) : []) {
      await need(LINE);
      write(line, RIGHT);
      y += LINE;
    }
    if (note.pictures.length) {
      await need(LINE);
      write(note.pictures.length > 1 ? `${fa(note.pictures.length)} عکسِ این مورد در صفحه‌های بعد است.` : 'عکسِ این مورد در صفحه‌ی بعد است.', RIGHT, { size: 29, colour: SOFT });
      await turn();
      for (const { id, width, height } of note.pictures) {
        const jpeg = await pictureNow(id);
        if (jpeg) pages.push({ jpeg, width, height });
      }
    } else y += 10;
  }
  if (y > EDGE) await turn();

  const at = now();
  pages.push({ lines: [`Jib, ${at.day} ${at.time}`, '', ...notes.flatMap((n, i) => factsOf(n, i + 1))] });
  const data = { app: 'jib-notes', v: 1, notes: notes.map(({ kind, text, place, at: when, pictures, facts }) => ({ kind, text, place, at: new Date(when).toISOString(), pictures: pictures.length, facts })) };
  return new File([pdfOf(pages, { name: 'jib-notes.json', data: encode(data) })], `Jib-${at.day}-${at.time.replace(':', '')}.pdf`, { type: 'application/pdf' });
}
