import type { Bytes } from '../vault/crypto.ts';

/** A page is one picture, in its own shape, or lines of plain Latin text, which go on over more pages when they have to. */
export type PdfPage = { jpeg: Bytes; width: number; height: number } | { lines: readonly string[] };

/* A4, in points. */
const WIDTH = 595;
const HEIGHT = 842;
const EDGE = 36;
const SIZE = 8;
const STEP = 10.5;
/** A letter of Courier is six tenths of its size wide. */
const PER_LINE = Math.floor((WIDTH - 2 * EDGE) / (SIZE * 0.6));
const PER_PAGE = Math.floor((HEIGHT - 2 * EDGE) / STEP);

const encoder = new TextEncoder();
const join = (parts: readonly (string | Bytes)[]): Bytes => {
  const all = parts.map((p) => (typeof p === 'string' ? encoder.encode(p) : p));
  const out = new Uint8Array(all.reduce((sum, p) => sum + p.length, 0));
  let at = 0;
  for (const p of all) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};

/** Only signs that Courier has, and none that means something to the file itself. */
const plain = (text: string): string => text.replace(/[^ -~]/gu, '?').replace(/[\\()]/g, '\\$&');
const pieces = (line: string): string[] => line.match(new RegExp(`.{1,${PER_LINE}}`, 'gu')) ?? [''];

/**
 * Writes a PDF: the pages, and one file attached to it. Nothing here knows Persian. Text in Persian comes as a picture, drawn
 * by the browser, which knows how its letters join.
 */
export function pdfOf(pages: readonly PdfPage[], attached: { name: string; data: Bytes }): Bytes {
  const objects: Bytes[] = [];
  /** The first three have their places before they are written, because others point at them. */
  const CATALOG = 1;
  const PAGES = 2;
  const FONT = 3;
  let last = FONT;
  const put = (n: number, ...parts: (string | Bytes)[]): number => {
    objects[n - 1] = join([`${n} 0 obj\n`, ...parts, '\nendobj\n']);
    return n;
  };
  const add = (...parts: (string | Bytes)[]): number => put(++last, ...parts);
  const stream = (about: string, data: Bytes): number => add(`<< ${about}/Length ${data.length} >>\nstream\n`, data, '\nendstream');
  const page = (width: number, height: number, uses: string, content: string): number => {
    const drawn = stream('', encoder.encode(content));
    return add(`<< /Type /Page /Parent ${PAGES} 0 R /MediaBox [0 0 ${width} ${height}] /Resources << ${uses} >> /Contents ${drawn} 0 R >>`);
  };

  const kids = pages.flatMap((p) => {
    if ('jpeg' in p) {
      const height = Math.round((WIDTH * p.height * 100) / p.width) / 100;
      const image = stream(`/Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode `, p.jpeg);
      return page(WIDTH, height, `/XObject << /P ${image} 0 R >>`, `q ${WIDTH} 0 0 ${height} 0 0 cm /P Do Q`);
    }
    const lines = p.lines.flatMap(pieces);
    return Array.from({ length: Math.ceil(lines.length / PER_PAGE) }, (_, i) => {
      const shown = lines.slice(i * PER_PAGE, (i + 1) * PER_PAGE).map((line) => `(${plain(line)}) Tj T*`);
      return page(WIDTH, HEIGHT, `/Font << /F ${FONT} 0 R >>`, `BT /F ${SIZE} Tf ${STEP} TL ${EDGE} ${HEIGHT - EDGE - SIZE} Td\n${shown.join('\n')}\nET`);
    });
  });
  const file = stream('/Type /EmbeddedFile /Subtype /application#2Fjson ', attached.data);
  const name = plain(attached.name);
  const spec = add(`<< /Type /Filespec /F (${name}) /UF (${name}) /EF << /F ${file} 0 R >> >>`);

  put(CATALOG, `<< /Type /Catalog /Pages ${PAGES} 0 R /Names << /EmbeddedFiles << /Names [(${name}) ${spec} 0 R] >> >> >>`);
  put(PAGES, `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`);
  put(FONT, '<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>');

  // The second line is there so that no program on the way takes the file for a text and changes it.
  const head = join(['%PDF-1.7\n', new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a])]);
  let at = head.length;
  const places = objects.map((o) => {
    const from = at;
    at += o.length;
    return `${String(from).padStart(10, '0')} 00000 n \n`;
  });
  const count = objects.length + 1;
  return join([
    head, ...objects, `xref\n0 ${count}\n0000000000 65535 f \n`, ...places,
    `trailer\n<< /Size ${count} /Root ${CATALOG} 0 R >>\nstartxref\n${at}\n%%EOF\n`,
  ]);
}
