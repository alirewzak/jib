import type { CSSProperties } from 'react';
import type { Budget } from '../core/ledger.ts';
import { short } from '../core/money.ts';
import { gather, quilt, type Share } from '../core/quilt.ts';
import { hueOf } from './hues.ts';
import { Patch } from './parts.tsx';
import { useWide } from './platform.ts';
import { go, openSheet } from './ui.ts';

const REST = 'rest';

/** Where the money of this month went, as a patchwork: the bigger the patch, the more was spent there. */
export function Quilt({ budget, nameless }: { budget: Budget; nameless: number }) {
  const shares: Share<string>[] = [...budget.rows.map((r) => ({ item: r.category.id, size: r.spent })), { item: '', size: nameless }];
  const { big, rest } = gather(shares);
  // One or two patches need no more than a strip.
  const ratio = (useWide() ? 2 : 1.42) * (big.length + (rest ? 1 : 0) < 3 ? 1.7 : 1);
  const patches = quilt(rest ? [...big, { item: REST, size: rest.size }] : big, ratio);
  const sizes = new Map(shares.map((s) => [s.item, s.size]));

  const about = (id: string): { name: string; icon: string; open: () => void } => {
    if (id === REST) return { name: 'بقیه', icon: 'shapes', open: () => go('budget') };
    if (!id) return { name: 'بی‌اسم', icon: 'ask', open: () => openSheet({ kind: 'name' }) };
    const { name, icon } = budget.rows.find((r) => r.category.id === id)!.category;
    return { name, icon, open: () => go('spending', `c=${id}`) };
  };

  return (
    <ul className="quilt" style={{ aspectRatio: ratio }}>
      {patches.map(({ item, x, y, w, h }, i) => {
        const { name, icon, open } = about(item);
        const over = (budget.rows.find((r) => r.category.id === item)?.left ?? 0) < 0;
        return (
          <li key={item} style={{ insetInlineStart: `${x * 100}%`, insetBlockStart: `${y * 100}%`, inlineSize: `${w * 100}%`, blockSize: `${h * 100}%`, '--n': i } as CSSProperties}>
            <button type="button" className="piece" data-hue={hueOf(icon)} data-weave={i % 5} onClick={open}>
              <Patch icon={icon} />
              <span className="piece-name">{name}</span>
              <b>{short(item === REST ? rest!.size : sizes.get(item)!)}</b>
              {over && <small>از سقف رد شد</small>}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
