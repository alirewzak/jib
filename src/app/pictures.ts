import type { Bytes } from '../vault/crypto.ts';

/** The long side of the screen of a large phone. A picture is kept that sharp and no sharper. */
const LONGEST = 2_900;

export interface Picture { bytes: Bytes; width: number; height: number }

export function canvasOf(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  const pen = canvas.getContext('2d')!;
  pen.fillStyle = '#fff';
  pen.fillRect(0, 0, width, height);
  return [canvas, pen];
}

export const jpegOf = (canvas: HTMLCanvasElement, quality: number): Promise<Bytes> =>
  new Promise((resolve, reject) => {
    canvas.toBlob((blob) => void (blob ? blob.arrayBuffer().then((b) => resolve(new Uint8Array(b)), reject) : reject(new Error('no picture'))), 'image/jpeg', quality);
  });

/** Whatever kind of picture the phone gives, it is kept as a JPEG. That also leaves behind where and when it was taken. */
export async function readPicture(file: Blob): Promise<Picture> {
  const bitmap = await createImageBitmap(file);
  const part = Math.min(1, LONGEST / Math.max(bitmap.width, bitmap.height));
  const [width, height] = [Math.round(bitmap.width * part), Math.round(bitmap.height * part)];
  const [canvas, pen] = canvasOf(width, height);
  pen.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  return { bytes: await jpegOf(canvas, 0.86), width, height };
}

/** Draws a picture small. The page may not load pictures from anywhere, not even from its own memory, so it is drawn by hand. */
export async function drawSmall(canvas: HTMLCanvasElement, bytes: Bytes, height: number): Promise<void> {
  const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }));
  const part = height / bitmap.height;
  canvas.width = Math.round(bitmap.width * part);
  canvas.height = height;
  const pen = canvas.getContext('2d')!;
  pen.imageSmoothingQuality = 'high';
  pen.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
}
