// The trade in the giraffe's mouth, the carrot for the cup, happens only when there is a cup.
//
// The carrot leaves by the scroll (carrotAt) and the cup comes in by the scroll (cupAway), but both read
// `trade.s`, not the scroll itself: it waits at the start of the trade until the cup can be drawn. If the
// visitor has scrolled past it by then, it catches up in a moment, so the trade plays instead of popping.
// The page's scroll is never touched.

import { drinksView, handOff } from "./drinks-plan";
import { CARROT, giraffeView, smooth } from "./giraffe-plan";

/** seconds to catch up with the scroll */
const CATCH_UP = 1.2;

/** mutable on purpose, like giraffeView: one writer (stepTrade), read by whoever draws the carrot or the cup */
export const trade = {
  /** the scroll position (giraffeView.s) the carrot and the cup are drawn at */
  s: 0,
};

/** whoever can draw the cup: its 3D (drinks-scene.tsx), or its picture (giraffe.tsx) */
const ready = { model: false, picture: false };
export function setCupReady(as: keyof typeof ready, is: boolean): void {
  ready[as] = is;
}

/** 0 → 1: how far it has caught up; 1 = it follows the scroll */
let caught = 1;

/** once a tick, after the scrub. @param layered the carrot is a layer of its own, not part of one picture */
export function stepTrade(layered: boolean, delta: number): void {
  const { s } = giraffeView;
  const open = (ready.model || ready.picture) && (layered || drinksView.s > handOff.travel.to);
  if (!open || s <= CARROT.from) {
    trade.s = Math.min(s, CARROT.from);
    caught = open ? 1 : 0;
    return;
  }
  if (caught < 1) caught = Math.min(1, caught + delta / CATCH_UP);
  trade.s = CARROT.from + (s - CARROT.from) * smooth(0, 1, caught);
}
