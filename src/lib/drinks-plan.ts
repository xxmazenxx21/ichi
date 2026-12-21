// The signature drinks' choreography (src/components/sections/signature.tsx), in one place.
//
// Everything is a pure function of `drinksView`: `s`, the svh of scroll since this section's stage stuck,
// `turn`, how far the ring has been turned by hand, and `size`, the stage as it is laid out.
// Two things draw from these numbers, so they always line up: the 3D (src/three/drinks) and the names
// and buttons over the cups (signature.tsx).
//
// The stage overlaps the end of the giraffe (it sticks at the giraffe's s = DRINKS_FROM), so one cup
// can leave the giraffe's mouth and travel down into this section.
//
//     6 …  73   the trade: the carrot slides out, the cup slides in (giraffe-plan.ts); waits for the cup (trade.ts)
//    73 … 128   the giraffe holds the cup
//   128 … 232   the painting scrolls away; the cup travels down to its place, 一
//   214 … 240   the two clear cups appear in theirs, empty
//   236 … 268   the three kanji are written above the cups, all at once
//   270 … 330   their strokes slide into the cups and become the drinks, all at once
//   332 … 362   the three rise together; the names come in
//   366 … 400   they settle into the ring, and the camera looks down at them a little
//   400 … 420   the title, then the "Full menu" link; from here the ring turns by hand
//
// Units: centimetres in the scene, px on the stage.

import { featuredDrinks } from "@/data/menu";

import { CARROT, GIRAFFE_RUN } from "./giraffe-plan";

/** the giraffe's scroll position where this section's stage sticks */
export const DRINKS_FROM = CARROT.from - 6;

export type Span = { from: number; to: number };

const landed = GIRAFFE_RUN - DRINKS_FROM + 104;

export const handOff = {
  trade: { from: CARROT.from - DRINKS_FROM, to: CARROT.to - DRINKS_FROM },
  /** the phone's snap point: the cup in the giraffe's mouth */
  hold: GIRAFFE_RUN - DRINKS_FROM - 14,
  travel: { from: GIRAFFE_RUN - DRINKS_FROM, to: landed },
} as const;

/** the one scene, in order */
export const beats = {
  enter: { from: landed - 18, to: landed + 8 },
  draw: { from: landed + 4, to: landed + 36 },
  join: { from: landed + 38, to: landed + 98 },
  rise: { from: landed + 100, to: landed + 130 },
  names: { from: landed + 114, to: landed + 132 },
  settle: { from: landed + 134, to: landed + 168 },
  title: { from: landed + 168, to: landed + 184 },
  menu: { from: landed + 176, to: landed + 188 },
} as const satisfies Record<string, Span>;

/** svh of scroll while the stage is stuck: a rest after the link */
export const DRINKS_RUN = beats.menu.to + 34;

/** where a phone comes to rest on its way through; past the last one it scrolls freely */
export const drinkStops: readonly number[] = [0, handOff.hold, beats.menu.to];

/** the strokes of one drink share the beat equally: every drink starts and ends with the others */
export function strokeSpans(count: number): { draw: Span; join: Span }[] {
  const part = ({ from, to }: Span, k: number): Span => ({
    from: from + ((to - from) * k) / count,
    to: from + ((to - from) * (k + 1)) / count,
  });
  // written top to bottom; they become the drink from the bottom up
  return Array.from({ length: count }, (_, i) => ({ draw: part(beats.draw, i), join: part(beats.join, count - 1 - i) }));
}

// ---- the stage -------------------------------------------------------------------------------------

export type Box = { x: number; y: number; width: number; height: number };
export type StageSize = {
  /** the stage (100lvh), and the height seen with a phone's URL bar out */
  w: number;
  h: number;
  fold: number;
  /** side by side; otherwise (a phone held upright) a pyramid. The same query as in index.css */
  wide: boolean;
  /** the boxes of the layout (index.css) the cups form in and stand in */
  form: Box;
  stand: Box;
};
export const WIDE = "(min-width: 48rem), (min-aspect-ratio: 1/1)";

/** mutable on purpose, like scrollState: one writer each, read every frame */
export const drinksView = {
  /** GSAP's scrubbed timeline */
  s: 0,
  /** the ring (drinks-ring.ts), in cups: 1 = the next cup has come to the front */
  turn: 0,
  onScreen: false,
  size: null as StageSize | null,
  /** 0 → 1 per drink, written by the 3D: 0 = not loaded yet, 1 = it stands where the scroll says */
  arrived: [0, 0, 0],
};

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const RAD = Math.PI / 180;
/** 0 → 1 across a span, eased at both ends: nothing starts or stops abruptly, nothing overshoots */
export const ease = (span: Span, s: number): number => {
  const t = linear(span, s);
  return t * t * (3 - 2 * t);
};
export const linear = ({ from, to }: Span, s: number): number => clamp01((s - from) / (to - from));

// ---- the camera ------------------------------------------------------------------------------------

/** cm from the camera to the middle of the cups: the perspective is the same on every screen */
export const DISTANCE = 135;
/** the height it looks at: the middle of a cup */
export const AIM = 6.3;
/** degrees above the table: as the cups form, and once they have settled, when one sees into them */
export const LEVEL = 7;
const TILT = 27;
/** the kanji over each cup: its square, and the room between them, cm */
export const KANJI = { size: 10.5, middle: 19.8 } as const;
const KANJI_TOP = KANJI.middle + 4;

/** how the cups are seen: `x`, `y` is where the middle of the front cup is on the stage, `scale` px per cm there */
export type DrinksShot = { x: number; y: number; scale: number; elevation: number };

/** the cups at the sides stand further away: their size against the front one, on a phone and in a row */
const SIDE = { phone: 0.72, wide: 0.86 } as const;
/** cm away from the front cup for a size */
const behind = (size: number) => DISTANCE * (1 / size - 1);
/** the pyramid: how far its sides are from the middle, and how much lower they stand, on screen */
const PYRAMID = { x: 11.6, drop: 4.4 } as const;
/** the row: cm from cup to cup */
const ROW = 14.5;

export function shotAt(s: number, { wide, form, stand }: StageSize, out: DrinksShot): DrinksShot {
  const bottom = wide ? -1 : -5.5;
  const forming = Math.min(form.width / (wide ? 2 * ROW + KANJI.size : 24.4), form.height / (KANJI_TOP - bottom));
  const standing = Math.min(stand.width / (wide ? 36 : 15), stand.height / 15.6);
  const rise = ease(beats.rise, s);
  const settle = ease(beats.settle, s);
  out.x = mix(form.x + form.width / 2, stand.x + stand.width / 2, rise);
  out.y = mix(form.y + form.height / 2 + ((KANJI_TOP + bottom) / 2 - AIM) * forming, stand.y + stand.height / 2, rise);
  // on a phone the cup in the middle comes the rest of the way as the ring opens
  out.scale = forming * (standing / forming) ** (wide ? rise : 0.45 * rise + 0.55 * settle);
  out.elevation = mix(LEVEL, TILT, settle);
  return out;
}

/** a point of the scene on the stage; returns px per cm there. The same camera as drinks-scene.tsx */
export function projectDrink(shot: DrinksShot, x: number, y: number, z: number, out: { x: number; y: number }): number {
  const sin = Math.sin(shot.elevation * RAD);
  const cos = Math.cos(shot.elevation * RAD);
  const up = y - AIM;
  const scale = (shot.scale * DISTANCE) / (DISTANCE - up * sin - z * cos);
  out.x = shot.x + x * scale;
  out.y = shot.y - (up * cos - z * sin) * scale;
  return scale;
}

// ---- the cups' places ------------------------------------------------------------------------------

const COUNT = featuredDrinks.length;
/** which drink is in front before anyone turns the ring: the one in the middle of the row, or 一 */
export const homeOf = (wide: boolean): number => (wide ? 1 : 0);

/** places from the front, −1.5 → 1.5: 1 = the next one, on the right. They go round */
export function placeOf(i: number, turn: number, wide: boolean): number {
  const away = i - homeOf(wide) - turn;
  return away - COUNT * Math.round(away / COUNT);
}

export type CupPlace = {
  x: number;
  y: number;
  z: number;
  /** 1 = in front, 0 = a whole place away or more */
  front: number;
  /** radians: a cup on the side faces outwards a little */
  facing: number;
};

/** the foot of a cup, towards the visitor */
const FOOT = 3.2;
/** the height for a cup at depth `z` to stand on the front cup's line on the screen, or `drop` cm below it */
function levelAt(z: number, drop: number, { elevation }: DrinksShot): number {
  const sin = Math.sin(elevation * RAD);
  const cos = Math.cos(elevation * RAD);
  const line = (-AIM * cos - FOOT * sin) / (DISTANCE + AIM * sin - FOOT * cos) - drop / DISTANCE;
  return AIM + (line * (DISTANCE - (z + FOOT) * cos) + (z + FOOT) * sin) / (cos + line * sin);
}
/** the point under a cup where its name hangs */
export const projectFoot = (shot: DrinksShot, { x, y, z }: CupPlace, out: { x: number; y: number }) => projectDrink(shot, x, y, z + FOOT, out);

export function cupAt(i: number, s: number, turn: number, shot: DrinksShot, size: StageSize, out: CupPlace): CupPlace {
  const { wide } = size;
  const settle = ease(beats.settle, s);
  // only a ring can be turned: scrolling back up turns it back
  const home = Math.round(placeOf(i, 0, wide));
  const angle = (placeOf(i, turn * settle, wide) * 2 * Math.PI) / COUNT;
  const back = 1 - Math.cos(angle);

  // the ring: on a phone the side cups stand half out of the screen, whatever its shape
  const smaller = wide ? SIDE.wide : SIDE.phone;
  const z = (-behind(smaller) * back) / 1.5;
  const side = wide ? 16.5 : Math.max(11.5, (size.w / 2 / shot.scale - 0.4) / smaller);
  const x = (side / Math.sin((2 * Math.PI) / COUNT)) * Math.sin(angle);
  // before it: the row, or the pyramid
  const lower = !wide && home !== 0;
  out.x = mix(home * (wide ? ROW : PYRAMID.x), x, settle);
  out.z = mix(lower ? -behind(SIDE.phone) : 0, z, settle);
  // the ring keeps to one line on the screen; on a phone the cups at the back are a touch higher
  const drop = mix(lower ? PYRAMID.drop : 0, wide ? 0 : -0.5 * back, settle);
  out.y = out.z === 0 && drop === 0 ? 0 : levelAt(out.z, drop, shot);
  out.front = 1 - Math.min(1, Math.abs(placeOf(i, turn * settle, wide)));
  out.facing = 0.3 * Math.sin(angle) * settle;
  return out;
}
