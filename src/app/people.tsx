import { type Group, ME, type Person } from '../core/model.ts';
import { type Rial, toman } from '../core/money.ts';
import type { Hue } from './hues.ts';
import { calledOf, Icon, TomanField } from './parts.tsx';

/** Everyone in a group has a colour of their own and keeps it. The user has the same one everywhere. */
const COLOURS: readonly Hue[] = ['coral', 'green', 'gold', 'teal', 'pink', 'orange', 'cyan', 'lime', 'red', 'brown'];
export function hueOfPerson(people: readonly Person[], id: string): Hue {
  if (id === ME) return 'denim';
  const at = people.filter((p) => p.id !== ME).findIndex((p) => p.id === id);
  return at < 0 ? 'slate' : COLOURS[at % COLOURS.length]!;
}

/** Somebody, as the first letter of their name on a round drop of their colour. The name stands beside it. */
export const Head = ({ group, id }: { group: Group; id: string }) => (
  <span className="head" data-hue={hueOfPerson(group.people, id)} aria-hidden="true">{id === ME ? 'تو' : [...calledOf(group, id)][0]}</span>
);

/** From one to the other. */
export const FromTo = ({ group, from, to }: { group: Group; from: string; to: string }) => (
  <span className="from-to" aria-hidden="true"><Head group={group} id={from} /><Icon name="next" size={16} /><Head group={group} id={to} /></span>
);

/** The keyboard of a phone lies over the people. It is not needed any more once one of them is tapped. */
const putKeyboardAway = (): void => (document.activeElement as HTMLElement | null)?.blur();

/** In a small group nobody needs a button for all at once. */
const MANY = 5;

/** The people of a group, to tap. A coin marks those who paid, a tick those it was for. */
export function People({ label, group, picked, mark, onPick, onAll }: {
  label: string; group: Group; picked: readonly string[]; mark: 'coin' | 'tick'; onPick: (id: string) => void; onAll?: (all: boolean) => void;
}) {
  const all = group.people.every((p) => picked.includes(p.id));
  return (
    <div className="people" role="group" aria-label={label} data-mark={mark}>
      {onAll && group.people.length >= MANY && (
        <button type="button" className="everyone" aria-pressed={all} onClick={() => { putKeyboardAway(); onAll(!all); }}><span className="head"><Icon name="users" size={22} /></span><span>همه</span></button>
      )}
      {group.people.map(({ id }) => (
        <button type="button" key={id} aria-pressed={picked.includes(id)} onClick={() => { putKeyboardAway(); onPick(id); }}><Head group={group} id={id} />{picked.includes(id) && <i className="mark" aria-hidden="true">{mark === 'tick' && <Icon name="check" size={14} />}</i>}<span>{calledOf(group, id)}</span></button>
      ))}
    </div>
  );
}

export type Amounts = Readonly<Record<string, Rial>>;

/** An amount for each of these people. Whoever has none gets what stands there in grey: the same share of the rest. */
export function OwnAmounts({ label, group, among, amounts, shares, onChange }: {
  label: string; group: Group; among: readonly string[]; amounts: Amounts; shares: Amounts | null; onChange: (amounts: Amounts) => void;
}) {
  return (
    <div className="own-amounts" role="group" aria-label={label}>
      {among.map((id) => (
        <label key={id}>
          <Head group={group} id={id} /><span>{calledOf(group, id)}</span>
          <span className="with-unit">
            <TomanField aria-label={`${calledOf(group, id)}، به تومان`} placeholder={shares?.[id] ? toman(shares[id]) : '۰'} value={amounts[id] ?? null} onChange={(value) => {
              const { [id]: _before, ...others } = amounts;
              onChange(value === null ? others : { ...others, [id]: value });
            }} />
            <small>تومان</small>
          </span>
        </label>
      ))}
    </div>
  );
}
