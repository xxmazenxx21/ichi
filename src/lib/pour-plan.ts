// The pour's choreography (scene 2), in one place for the DOM timeline
// (src/components/sections/pour.tsx, GSAP) and the 3D scene
// (src/three/pour/, read every frame). Every position is in svh of scroll
// since the pour's stage started sticking; the GSAP timeline uses the same
// numbers as its time, so the DOM and the 3D can never drift apart.
//
//   0 ─ 45     the dive: while the hero's camera finishes its push-in on the
//              cup, an iris opens from the cup into the studio (dark at first)
//   25 ─ 115   the studio lights up, a light sweeps the empty glass, short turntable
//   110 ─ 205  ice: six cubes fall, strike the bottom and each other, settle
//   205 ─ 320  milk: a stream from above, a crown on the ice, the level rises
//   320 ─ 500  espresso: a thin amber stream, clouds and tendrils sinking (the money shot)
//   500 ─ 590  the finish: last drip, condensation, the glass turns, light sweep
//   610 ─ 660  the page's own background rises over the studio
//   640 ─ 700  the payoff: the real product photo, name and price
//   700 ─ 720  hold, then the stage lets go and the story scrolls in

export const POUR_OVERLAP = 45;
export const POUR_RUN = 720;

export type PourBeatId = "ice" | "milk" | "espresso";

export const pourPlan = {
  iris: { from: 0, to: 45 },
  reveal: { from: 25, to: 115 },
  beats: {
    ice: { from: 110, to: 205 },
    milk: { from: 205, to: 320 },
    espresso: { from: 320, to: 500 },
  },
  finish: { from: 500, to: 590 },
  curtain: { from: 610, to: 660 },
  /** the big words: [in-start, in-end, out-start, out-end] */
  words: {
    ice: [118, 142, 180, 197],
    milk: [214, 238, 296, 313],
    espresso: [330, 356, 446, 464],
  },
  payoff: { from: 640, to: 700 },
} as const satisfies {
  iris: { from: number; to: number };
  reveal: { from: number; to: number };
  beats: Record<PourBeatId, { from: number; to: number }>;
  finish: { from: number; to: number };
  curtain: { from: number; to: number };
  words: Record<PourBeatId, readonly [number, number, number, number]>;
  payoff: { from: number; to: number };
};

/** which beat the pour is on at s (null before the first and after the last) */
export function beatAt(s: number): PourBeatId | null {
  const { ice, milk, espresso } = pourPlan.beats;
  if (s < ice.from || s >= espresso.to) return null;
  if (s < milk.from) return "ice";
  if (s < espresso.from) return "milk";
  return "espresso";
}

/** the beats in order, with the copy. TODO(ichi): real words and lines (one word each: they stand behind the glass in 3D). */
export const pourSteps = [
  { id: "ice", word: "Step 1", line: "Lorem ipsum dolor" },
  { id: "milk", word: "Step 2", line: "Sit amet elit" },
  { id: "espresso", word: "Step 3", line: "Consectetur adipiscing elit sed do" },
] as const satisfies readonly { id: PourBeatId; word: string; line: string }[];

/**
 * The bridge to the 3D (cafe-motion §1: one writer, one reader). GSAP's
 * scrubbed timeline tweens `s` itself (already smoothed by the scrub); the
 * pour's 3D scene reads it every frame. `stuck`: the stage sits at the top of
 * the screen (raw scroll). Plain numbers, no React state.
 */
export const pourView = {
  s: 0,
  stuck: false,
  /** the section is on screen at all */
  onScreen: false,
};
