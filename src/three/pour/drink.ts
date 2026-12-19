import * as THREE from "three";

import { GLASS, innerRadius } from "./glass-shape";
import { ICE } from "./ice-rest";
import {
  type Impact,
  type StreamSpec,
  easeOut,
  fallTime,
  flowAt,
  headAt,
  icePoses,
  impactAt,
  inOut,
  POUR,
  levelAt,
  mix,
  smooth,
  span,
  STREAMS,
} from "./motion";
import { drive } from "./shared";

// The drink's per-frame state (pure functions of s): its surface, the ice it
// carries (for the drink's shader), each stream's landing point and the splash
// it makes. pour-scene.tsx calls updateDrink once per frame; the liquid and
// the streams read the results (drive.* uniforms, streamFrames).

const WALL_FOOT = GLASS.base + GLASS.fillet;
const FILLET_R = innerRadius(WALL_FOOT) - GLASS.fillet;
/** the liquid stays this far inside the glass (the glass draws over it) */
const SKIN = 0.0012;

/** radius of the drink's surface at level y (inside the floor's fillet while it is shallow) */
export function surfaceRadius(y: number): number {
  if (y >= WALL_FOOT) return innerRadius(y) - SKIN;
  const below = WALL_FOOT - y;
  if (below >= GLASS.fillet) return FILLET_R;
  return FILLET_R + Math.sqrt(GLASS.fillet ** 2 - below ** 2) - SKIN;
}

export type Splash = {
  /** where the stream lands (glass-local) and the surface's normal there */
  impact: Impact;
  /** svh since the head landed (< 0: still falling or not poured) */
  age: number;
  /** 0..1 stream arriving at the landing point now */
  flow: number;
  /** svh since the tail landed (< 0: still pouring) */
  after: number;
};

const newSplash = (): Splash => ({ impact: { y: 0, nx: 0, ny: 1, nz: 0, onIce: false }, age: -1, flow: 0, after: -1 });
export const streamFrames: Record<keyof typeof STREAMS, Splash> = { milk: newSplash(), espresso: newSplash() };

/** a little above where each stream's line leaves the top of the screen (world y; the scene writes it after the camera): its tube starts there */
export const streamTop: Record<keyof typeof STREAMS, { value: number }> = { milk: { value: 2.8 }, espresso: { value: 2.8 } };

const unit = new THREE.Vector3(1, 1, 1);

function splashAt(spec: StreamSpec, s: number, out: Splash) {
  impactAt(s, spec.xz[0], spec.xz[1], out.impact);
  const y = out.impact.y;
  const land = spec.release + fallTime(y);
  const head = headAt(spec, s);
  out.age = head <= y ? s - land : -1;
  out.flow = out.age >= 0 ? flowAt(spec, s - fallTime(y)) : 0;
  const tail = spec.stop + fallTime(y);
  out.after = s >= tail ? s - tail : -1;
}

export function updateDrink(s: number) {
  const level = levelAt(s);
  const radius = surfaceRadius(level);
  // the meniscus climbs the wall once the drink stands against it
  const men = 0.0055 * span(level, WALL_FOOT, WALL_FOOT + 0.03);
  drive.uDrink.value.set(level, radius, men, 1);
  drive.uFill.value = level;

  // the ice, for the drink's shader
  const poses = icePoses(s);
  for (let i = 0; i < ICE.length; i++) {
    const pose = poses[i];
    const c = ICE[i];
    drive.uIceInv.value[i].compose(pose.p, pose.q, unit).invert();
    drive.uIceDim.value[i].set(c.half[0], c.half[1], c.half[2], pose.scale > 0 ? c.round : -1);
  }

  // the streams: where they land, and the rings and swell they raise
  let ringX = 0;
  let ringZ = 0;
  let rings = 0;
  let swell = 0;
  for (const kind of ["milk", "espresso"] as const) {
    const spec = STREAMS[kind];
    const frame = streamFrames[kind];
    splashAt(spec, s, frame);
    if (frame.age < 0) continue;
    // on the ice the stream breaks up before it reaches the drink: fewer rings
    const k = frame.flow * (frame.impact.onIce ? 0.3 : 1) * (kind === "espresso" ? 0.55 : 1);
    if (k >= rings) {
      ringX = spec.xz[0];
      ringZ = spec.xz[1];
      rings = k;
    }
    const settle = frame.after < 0 ? 1 : 1 - inOut(span(frame.after, 0, 18), 2);
    swell = Math.max(swell, easeOut(span(frame.age, 0, 4)) * settle * (kind === "espresso" ? 0.6 : 1));
  }
  drive.uRipple.value.set(ringX, ringZ, rings, swell);

  // the espresso (round 5, liquid.tsx espresso()): its ribbons sink from the landing point as it ages, the
  // drink turns slowly (the helix's turn), the caramel layer grows down from the top as it pours, and
  // after the pour it all settles into the product photo's layers
  const esp = streamFrames.espresso;
  const age = esp.age;
  const amount = inOut(span(s, POUR.espresso.from, POUR.espresso.to), 1.35);
  drive.uEsp.value.set(
    age < 0 ? 0 : smooth(span(age, 0, 1.5)),
    Math.max(age, 0),
    1.5 * inOut(span(s, POUR.espresso.from, 560), 1.6),
    smooth(span(s, 450, 515)),
  );
  drive.uEspShape.value.set(STREAMS.espresso.xz[0], STREAMS.espresso.xz[1], 0.01 + 0.2 * amount, level - GLASS.base);
  drive.uCoffee.value = drive.uEsp.value.x * Math.max(smooth(span(amount, 0, 0.5)), drive.uEsp.value.w);

  // the studio: the drink darkens the glass's shadow and colours its reflection
  const full = smooth(span(level, GLASS.base + 0.002, GLASS.base + 0.25));
  drive.uShadow.value.set(mix(0.3, 0.85, full), 0.6 * (1 - 0.5 * full), 0, level);
  // the espresso tints the column's reflection on the floor
  const latte = 0.6 * amount;
  drive.uColumn.value.setRGB(mix(0.3, 0.16, latte), mix(0.29, 0.1, latte), mix(0.27, 0.055, latte)).multiplyScalar(full);
  // condensation on the cold glass: a light mist once the ice is in, beads in the finish
  drive.uCondense.value = 0.22 * smooth(span(s, 150, 330)) + 0.78 * smooth(span(s, 468, 572));
}
