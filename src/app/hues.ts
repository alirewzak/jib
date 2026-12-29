import type { IconName } from './shapes.ts';

/** The colour of a category comes from its picture, so there is nothing more to choose. The values are in app.css. */
const HUES = {
  orange: ['basket', 'food', 'home'],
  sky: ['car', 'bus', 'plane', 'file', 'note'],
  brown: ['coffee', 'book', 'camera', 'pet'],
  teal: ['users', 'scissors', 'laptop', 'lock'],
  coral: ['gift', 'music', 'pizza'],
  red: ['health', 'pill', 'trash', 'bug'],
  lime: ['dumbbell', 'bike', 'game'],
  denim: ['shirt', 'study', 'card', 'phone', 'bank', 'save'],
  cyan: ['wifi', 'swap'],
  pink: ['home-heart', 'cake', 'baby'],
  gold: ['package', 'tag', 'fuel', 'face', 'bulb'],
  green: ['briefcase', 'wallet', 'check', 'arrow-down', 'message'],
  slate: ['shapes', 'tools', 'undo', 'clock'],
} as const satisfies Record<string, readonly IconName[]>;

export type Hue = keyof typeof HUES;

const byIcon = new Map<string, Hue>(Object.entries(HUES).flatMap(([hue, icons]) => icons.map((icon) => [icon, hue as Hue] as const)));

export const hueOf = (icon: string): Hue => byIcon.get(icon) ?? 'slate';

const DULL: readonly Hue[] = ['slate', 'brown'];
/** What shines when a month has too few colours of its own. */
const SPARE: readonly Hue[] = ['cyan', 'lime', 'orange', 'pink', 'teal'];

/** The five lights behind a month: the colours of what took the most, the biggest first. */
export const lightsOf = (hues: readonly Hue[]): Hue[] => [...new Set([...hues.filter((h) => !DULL.includes(h)), ...SPARE])].slice(0, 5);
