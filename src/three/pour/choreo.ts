import { pourPlan, type PourBeatId } from "@/lib/pour-plan";

import { ICE } from "./ice-rest";

// Everything the pour shows is a pure function of s (svh of scroll since the
// stage stuck; already smoothed by GSAP's scrub). No physics, no time: scroll
// back and the drink un-pours exactly. Hand-tuned keys, eased — never linear.

import { bell, easeIn, easeOut, inOut, mix, span } from "./motion";

export { bell, clamp01, easeIn, easeOut, inOut, mix, smooth, smoother, span } from "./motion";

// ---------------------------------------------------------------- camera
// The camera's framing and life live in framing.ts (round 4: the whole glass
// on screen at every moment, solved from its projection).

/** the first strike of the ice (svh): the camera shudders once, a little */
export const STRIKES = [ICE[0].drop.hit] as const;

/** a short, damped camera shudder after each strike (svh → a few mm) */
export function shudderAt(s: number, strikes: readonly number[], out: { x: number; y: number }) {
  out.x = 0;
  out.y = 0;
  for (const at of strikes) {
    const d = s - at;
    if (d < 0 || d > 10) continue;
    const env = Math.exp(-d / 2.2) * (1 - d / 10);
    out.y += -0.006 * env * Math.cos(d * 3.1);
    out.x += 0.0025 * env * Math.sin(d * 4.3);
  }
}

// ---------------------------------------------------------------- light

export type Lights = { key: number; rim: number; top: number; ambient: number; glow: number };
const lightsOut: Lights = { key: 0, rim: 0, top: 0, ambient: 0, glow: 0 };

/**
 * The studio is already half lit when the lens opens (the top light falls
 * straight into the glass: its floor is a pool of light, the rim a ring), and
 * wakes fully as the camera rises out of the mouth: rims, then key, then glow.
 */
export function lightsAt(s: number): Lights {
  lightsOut.rim = mix(0.45, 1, inOut(span(s, 10, 62), 2));
  lightsOut.key = mix(0.3, 1, inOut(span(s, 30, 98), 2));
  lightsOut.top = mix(0.85, 1, inOut(span(s, 40, 104), 2));
  lightsOut.ambient = mix(0.35, 1, inOut(span(s, 20, 100), 2));
  lightsOut.glow = mix(0.45, 1, inOut(span(s, 30, 110), 2));
  return lightsOut;
}

/** the strip that sweeps across the glass: [azimuth rad, strength] */
export function sweepAt(s: number, out: { az: number; k: number }) {
  if (s < 104) {
    out.az = mix(-1.3, 1.15, inOut(span(s, 26, 104), 2));
    out.k = bell(s, 26, 104) * 0.9;
  } else {
    out.az = mix(-1.2, 1.2, inOut(span(s, 520, 590), 2));
    out.k = bell(s, 520, 590) * 0.75;
  }
}

/**
 * The turntable: the glass's rotation about y (radians; its front, where a print goes, faces +z at 0).
 * The front passes the lens during the reveal, then rests ~43° to the right so
 * the pours happen on clear glass, and turns back to face the hero shot's
 * camera (az ≈ 16°) during the finish.
 */
export const POUR_TURN = 0.75;
/** the front faces the wide shot's camera at the end (its azimuth there: framing.ts, ≈ −9°) */
const FINAL_TURN = -0.16;
export function glassTurnAt(s: number): number {
  return mix(-0.4, POUR_TURN, inOut(span(s, 28, 112), 2)) + (FINAL_TURN - POUR_TURN) * inOut(span(s, 500, 592), 2);
}

// ---------------------------------------------------------------- iris + curtain

/** 0 → 1: how far the iris has opened from the hero's cup to the whole screen */
export function irisAt(s: number): number {
  return easeIn(span(s, pourPlan.iris.from, pourPlan.iris.to), 2.2);
}

/** 0 → 1: the page's background rising over the studio */
export function curtainAt(s: number): number {
  return inOut(span(s, pourPlan.curtain.from, pourPlan.curtain.to), 2);
}

// ---------------------------------------------------------------- words

/** a word's line-mask slide: −1 (below, hidden) → 0 (in place) → +1 (gone up) */
export function wordSlideAt(s: number, id: PourBeatId): number {
  const [a, b, c, d] = pourPlan.words[id];
  if (s < c) return easeOut(span(s, a, b), 3) - 1;
  return easeIn(span(s, c, d), 2);
}
