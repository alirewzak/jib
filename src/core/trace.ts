/** Numbers that go one way are only their beginning and their end. Where they turn back, something jumped, and that is kept. */
export function pathOf(values: readonly number[]): string {
  const moved = values.filter((v, i) => v !== values[i - 1]);
  const turns = moved.filter((v, i) => i === 0 || i === moved.length - 1 || v > moved[i - 1]! !== moved[i + 1]! > v);
  return turns.join('>');
}

/** The name of something in the code, such as `a.shared.parts`. */
const CODE = /^[\w$]+(\.[\w$]+)+$/;
/** What a browser says about a mistake, without what may be somebody's words or money: other letters, long numbers, and whatever it quotes. */
export const clean = (text: string): string => text
  .replace(/(["'`])(.*?)\1/g, (whole, _, said: string) => (CODE.test(said) ? whole : '"?"'))
  .replace(/[^ -~]+/g, '?')
  .replace(/\d{4,}/g, '#');
