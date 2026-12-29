import { type PointerEvent, type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { AboutId } from './about.ts';
import { Info } from './info.tsx';
import { makeRoom } from './keyboard.ts';
import { useStay } from './linger.tsx';
import { comeIn, goAway } from './motion.ts';
import { Icon } from './parts.tsx';
import { wide as inTheMiddle } from './platform.ts';
import { setUnsaved } from './ui.ts';

const PULLED_FAR = 110;
const PULLED_FAST = 0.6;

const atRest = (): string => (inTheMiddle.matches ? 'translateY(0px) scale(1)' : 'translateY(0px)');
/** Where a sheet comes from and goes to, in pixels, so that it can turn back at any moment. */
const outside = (dialog: HTMLElement): string => (inTheMiddle.matches ? 'translateY(22px) scale(.96)' : `translateY(${dialog.offsetHeight + 24}px)`);
const fade = (from: number, to: number): { opacity?: number[] } => (inTheMiddle.matches ? { opacity: [from, to] } : {});

/** How many sheets are open. Below them the page rests, and the moment one starts to leave it can be used again. */
let open = 0;
const pageRests = (by: 1 | -1): void => {
  open += by;
  document.getElementById('root')!.inert = open > 0;
};

/** True as long as any of this is not what it was when the sheet was opened. */
export function useChanged(...values: readonly unknown[]): boolean {
  const now = JSON.stringify(values);
  const [first] = useState(now);
  return now !== first;
}

const UNSAVED = { new: 'ثبت نشد', change: 'تغییر ذخیره نشد' } as const;

/**
 * A field marked `data-first` is what the sheet was opened for: it gets the focus. `tall` is for sheets that are typed in:
 * they reach up to the clock and never move, whether a keyboard lies over their lower half or not. `over` is for one that
 * lies above another sheet, which waits below it as it was. `unsaved` is what would be lost if it was closed now.
 */
export function Sheet({ title, about, head, onClose, children, foot, tall = false, over = false, unsaved = false }: {
  title: string; about?: AboutId | undefined; head?: ReactNode; onClose: () => void; children: ReactNode; foot?: ReactNode; tall?: boolean; over?: boolean; unsaved?: keyof typeof UNSAVED | false;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const shade = useRef<HTMLDivElement>(null);
  const id = useId();
  const { leaving, away, instead, gone } = useStay();

  useLayoutEffect(() => {
    if (leaving) return;
    const before = document.activeElement as HTMLElement | null;
    const dialog = ref.current!;
    const below = over ? [...document.querySelectorAll<HTMLElement>('dialog.sheet:not(.over)')] : [];
    for (const other of below) other.inert = true;
    pageRests(1);
    // It may have been here before: then nothing that took it away may hold it, or the field is looked for in the wrong place.
    for (const el of [dialog, shade.current!]) for (const animation of el.getAnimations()) animation.cancel();
    dialog.style.transform = '';
    // At once, while the tap that opened it still counts: only then does a phone bring up its keyboard. And before it moves:
    // a phone looks where the field is at this moment, and moves the whole page when that is not in sight.
    (dialog.querySelector<HTMLElement>('[data-first]') ?? dialog.querySelector('h2')!).focus({ preventScroll: true });
    return () => {
      for (const other of below) other.inert = false;
      pageRests(-1);
      if (before?.isConnected) before.focus({ preventScroll: true });
    };
  }, [leaving]);

  useLayoutEffect(() => {
    if (!leaving) setUnsaved(over ? 'note' : 'sheet', unsaved ? UNSAVED[unsaved] : '');
  }, [leaving, over, unsaved]);

  useLayoutEffect(() => {
    if (leaving) return;
    const dialog = ref.current!;
    if (instead) return void comeIn(dialog, { opacity: [0.5, 1] }, 200);
    comeIn(shade.current!, { opacity: [0, 1] }, 320);
    // While it is on its way, the caret would stand where the field is going to be.
    dialog.dataset.coming = '';
    comeIn(dialog, { transform: [outside(dialog), atRest()], ...fade(0, 1) }, inTheMiddle.matches ? 260 : 440).finished
      .then(() => delete dialog.dataset.coming, () => {});
  }, [leaving]);

  useLayoutEffect(() => {
    if (!leaving) return;
    const dialog = ref.current!;
    const { m42: at } = new DOMMatrixReadOnly(getComputedStyle(dialog).transform);
    goAway(shade.current!, { opacity: [1, 0] }, 240);
    goAway(dialog, { transform: [inTheMiddle.matches ? atRest() : `translateY(${at}px)`, outside(dialog)], ...fade(1, 0) }, inTheMiddle.matches ? 160 : 250).finished.then(gone, () => {});
  }, [leaving, gone]);

  useEffect(() => {
    if (leaving) return;
    const close = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || ref.current!.inert) return;
      e.preventDefault();
      onClose();
    };
    addEventListener('keydown', close);
    return () => removeEventListener('keydown', close);
  });

  /** Pulling the top edge down closes it, as people are used to on a phone. */
  const pull = (e: PointerEvent<HTMLElement>): void => {
    if (e.pointerType === 'mouse' || leaving || (e.target as HTMLElement).closest('button')) return;
    const dialog = ref.current!;
    const { currentTarget: edge, clientY: from, timeStamp: begun } = e;
    edge.setPointerCapture(e.pointerId);
    let far = 0;
    const move = (m: globalThis.PointerEvent): void => {
      far = Math.max(0, m.clientY - from);
      dialog.style.transform = `translateY(${far}px)`;
    };
    const end = (u: globalThis.PointerEvent): void => {
      edge.removeEventListener('pointermove', move);
      edge.removeEventListener('pointerup', end);
      edge.removeEventListener('pointercancel', end);
      if (u.type === 'pointerup' && (far > PULLED_FAR || (far > 30 && far / (u.timeStamp - begun) > PULLED_FAST))) return onClose();
      dialog.style.transform = '';
      if (far) comeIn(dialog, { transform: [`translateY(${far}px)`, atRest()] }, 320);
    };
    edge.addEventListener('pointermove', move);
    edge.addEventListener('pointerup', end);
    edge.addEventListener('pointercancel', end);
  };
  return createPortal(
    <>
      <div ref={shade} className={over ? 'shade over' : 'shade'} hidden={away} data-leaving={leaving || undefined} onClick={onClose} />
      <dialog ref={ref} open={!away} className={`sheet${tall ? ' tall' : ''}${over ? ' over' : ''}`} aria-modal="true" aria-labelledby={id} data-leaving={leaving || undefined}
        onMouseDown={(e) => makeRoom(e.target)} onClick={(e) => makeRoom((e.target as Element).closest('label')?.control)} onFocus={(e) => makeRoom(e.target)}>
        <header className="sheet-head" onPointerDown={pull}>
          <div className={head ? 'away' : 'titled'}><h2 id={id} tabIndex={-1}>{title}</h2>{about && <Info of={about} />}</div>
          {head}
          <button type="button" className="round" aria-label="بستن" onClick={onClose}><Icon name="x" /></button>
        </header>
        <div className="sheet-body"><div className="sheet-in">{children}</div></div>
        {foot && <footer className="sheet-foot">{foot}</footer>}
      </dialog>
    </>, document.body);
}
