// The signature drinks' choreography (src/components/sections/signature.tsx), in one place.
//
// Everything is a pure function of `drinksView.s`: svh of scroll since this section's stage stuck.
// The stage overlaps the end of the giraffe (it sticks at the giraffe's s = DRINKS_FROM), so one cup
// can leave the giraffe's mouth and travel down into this section.
//
//     6 …  73   the trade: the carrot slides out, the cup slides in (giraffe-plan.ts, same curve)
//    73 … 128   the giraffe holds the cup
//   128 … 232   the painting scrolls away; the cup travels down and becomes drink 一
//   then one block per drink (see `block`), one motion at a time:
//     draw   the kanji is written, stroke by stroke
//     enter  the empty cup slides in in front of it (drink 一 is already here)
//     join   the strokes slide into the cup, bottom first, and become the drink
//     text   kanji, reading, name and line
//     hold   the cup turns slowly (the phone's snap point)
//     look   the camera rises, looks into the cup, comes back down
//     leave  the cup slides out (not the last one: the "Full menu" link comes instead)

import { featuredDrinks } from "@/data/menu";

import { CARROT, GIRAFFE_RUN } from "./giraffe-plan";
import { kanjiStrokes } from "./kanji";

/** the giraffe's scroll position where this section's stage sticks */
export const DRINKS_FROM = CARROT.from - 6;

export const handOff = {
  trade: { from: CARROT.from - DRINKS_FROM, to: CARROT.to - DRINKS_FROM },
  /** the phone's snap point: the cup in the giraffe's mouth */
  hold: GIRAFFE_RUN - DRINKS_FROM - 14,
  travel: { from: GIRAFFE_RUN - DRINKS_FROM, to: GIRAFFE_RUN - DRINKS_FROM + 104 },
} as const;

export type Span = { from: number; to: number };
export type DrinkBlock = {
  draw: Span;
  enter: Span;
  /** each stroke, in writing order (top to bottom) */
  strokes: readonly { draw: Span; join: Span }[];
  join: Span;
  text: Span;
  hold: Span;
  rise: Span;
  fall: Span;
  leave: Span;
  /** where a phone rests */
  snap: number;
};

const DRAW = 17;
const JOIN = 22;
/** a single stroke has further to go: it wraps around the cup */
const JOIN_ONE = 50;

function block(start: number, strokeCount: number, first: boolean, last: boolean): DrinkBlock {
  let at = start;
  const take = (length: number): Span => ({ from: at, to: (at += length) });
  const draw = take(strokeCount * DRAW + 6);
  const enter = take(first ? 0 : 34);
  const each = strokeCount === 1 ? JOIN_ONE : JOIN;
  const join = take(strokeCount * each);
  const text = take(18);
  const hold = take(26);
  const rise = take(30);
  const inside = take(18);
  const fall = take(30);
  at += 6;
  const leave = take(last ? 24 : 34);
  return {
    draw,
    enter,
    strokes: Array.from({ length: strokeCount }, (_, i) => {
      const order = strokeCount - 1 - i;
      return {
        draw: { from: draw.from + i * DRAW, to: draw.from + (i + 1) * DRAW },
        join: { from: join.from + order * each, to: join.from + (order + 1) * each },
      };
    }),
    join,
    text,
    hold,
    rise,
    fall: { from: inside.to, to: fall.to },
    leave,
    snap: hold.from + 12,
  };
}

export const drinkBlocks: readonly DrinkBlock[] = (() => {
  let at = handOff.travel.to;
  return featuredDrinks.map(({ featured }, i) => {
    const made = block(at, kanjiStrokes[featured.kanji].length, i === 0, i === featuredDrinks.length - 1);
    at = made.leave.to;
    return made;
  });
})();

/** the "Full menu" link comes in as the last cup comes back down */
export const menuLink: Span = drinkBlocks[drinkBlocks.length - 1].leave;

/** svh of scroll while the stage is stuck: a rest after the link */
export const DRINKS_RUN = menuLink.to + 22;

/** where a phone rests, one swipe per drink: the giraffe's mouth, each drink, the link */
export const drinkSnaps: readonly number[] = [0, handOff.hold, ...drinkBlocks.map((b) => b.snap), DRINKS_RUN];

/** mutable on purpose, like scrollState: GSAP writes, the 3D reads */
export const drinksView = { s: 0, onScreen: false };

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
/** 0 → 1 across a span, eased at both ends: nothing starts or stops abruptly, nothing overshoots */
export const ease = ({ from, to }: Span, s: number): number => {
  const t = to > from ? clamp01((s - from) / (to - from)) : s >= from ? 1 : 0;
  return t * t * (3 - 2 * t);
};
export const linear = ({ from, to }: Span, s: number): number => (to > from ? clamp01((s - from) / (to - from)) : s >= from ? 1 : 0);
