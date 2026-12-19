import * as THREE from "three";

import { GLASS, innerRadius } from "./glass-shape.ts";
import { ICE, ICE_TOP } from "./ice-rest.ts";
import { floorAt, sdRoundBox } from "./ice-shape.ts";

// Motion curves of the pour's objects: pure functions of s (svh of scroll
// since the stage stuck). No physics engine, no clock: any s, forward or
// back, gives the same frame. Shared by the scene and by the offline check
// (scripts/pour-ice.mjs runs this file with plain `node`: .ts imports by full
// name and "three" only, never the @/ alias).

// ---------------------------------------------------------------- easing

export const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
/** 0 → 1 across [a, b] */
export const span = (s: number, a: number, b: number) => clamp01((s - a) / (b - a));
export const smooth = (t: number) => t * t * (3 - 2 * t);
export const smoother = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
export const inOut = (t: number, p = 2) => (t < 0.5 ? 0.5 * (2 * t) ** p : 1 - 0.5 * (2 - 2 * t) ** p);
export const easeIn = (t: number, p = 2) => t ** p;
export const easeOut = (t: number, p = 3) => 1 - (1 - t) ** p;
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** a repeatable 0..1 from a number */
export const hash01 = (x: number) => {
  const v = Math.sin(x * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
};
/** a bell 0 → 1 → 0 across [a, b] */
export const bell = (s: number, a: number, b: number) => Math.sin(Math.PI * span(s, a, b)) ** 2;

// ---------------------------------------------------------------- the liquid's level

// ---------------------------------------------------------------- the streams

/**
 * A poured stream: it leaves its (unseen) source at height SRC from `release`
 * to `stop` (svh), falling with gravity. Every parcel's radius is set by the
 * flow when it left the source, so the head and the thinning tail fall down
 * the stream by themselves. xz: where it falls (glass-local).
 */
export type StreamSpec = {
  release: number;
  stop: number;
  /** ramp of the flow at the start and at the end (svh) */
  rampIn: number;
  rampOut: number;
  xz: readonly [number, number];
  /** radius where it reaches the drink's height (~0.75) */
  radius: number;
};

export const STREAM_SRC = 2.8;
/** speed leaving the source and gravity (scene units per svh, per svh²) */
export const STREAM_V0 = 0.05;
export const STREAM_G = 0.064;

export const STREAMS = {
  milk: { release: 214, stop: 296, rampIn: 0.12, rampOut: 1.6, xz: [-0.068, -0.012], radius: 0.017 },
  // front-left of the glass (local), clear of every floating cube for the whole pour (checked offline)
  espresso: { release: 330, stop: 452, rampIn: 0.12, rampOut: 2.2, xz: [-0.12, 0.16], radius: 0.0065 },
} as const satisfies Record<string, StreamSpec>;

/** svh a parcel takes to fall from the source to height y */
export function fallTime(y: number): number {
  const h = Math.max(0, STREAM_SRC - y);
  return (-STREAM_V0 + Math.sqrt(STREAM_V0 * STREAM_V0 + 2 * STREAM_G * h)) / STREAM_G;
}

/** 0..1 flow leaving the source at time te */
export function flowAt(spec: StreamSpec, te: number): number {
  return smooth(span(te, spec.release, spec.release + spec.rampIn)) * (1 - smooth(span(te, spec.stop - spec.rampOut, spec.stop)));
}

/** the falling head's height at s (STREAM_SRC before release) */
export function headAt(spec: StreamSpec, s: number): number {
  const t = Math.max(0, s - spec.release);
  return STREAM_SRC - STREAM_V0 * t - 0.5 * STREAM_G * t * t;
}

/** when each stream fills the glass and how high the drink stands after it (y of the surface) */
export const POUR = {
  // the milk reaches the top of the ice at ~222, runs down through the stack, and the glass fills from the floor
  milk: { from: 224, to: 302, level: 0.86 },
  espresso: { from: 338, to: 458, level: 1.06 },
} as const;

// the hollow is a cone: the volume below height y has a closed form, and so does its inverse
const slope = (GLASS.r1 - GLASS.r0) / GLASS.height;
const r0 = innerRadius(0);
const volumeTo = (y: number) => (((r0 + slope * y) ** 3 - (r0 + slope * GLASS.base) ** 3) * Math.PI) / (3 * slope);
const levelFor = (v: number) => (Math.cbrt((3 * slope * v) / Math.PI + (r0 + slope * GLASS.base) ** 3) - r0) / slope;

/** the drink's surface height at s: the base when empty; each stream pours its volume at an even, eased rate */
export function levelAt(s: number): number {
  const milk = volumeTo(POUR.milk.level) * inOut(span(s, POUR.milk.from, POUR.milk.to), 1.35);
  const coffee = (volumeTo(POUR.espresso.level) - volumeTo(POUR.milk.level)) * inOut(span(s, POUR.espresso.from, POUR.espresso.to), 1.35);
  const v = milk + coffee;
  return v <= 0 ? GLASS.base : levelFor(v);
}

/** 0..1: how hard a stream is hitting the drink (the ice bobs with it) */
export function streamAt(s: number): number {
  const { milk, espresso } = POUR;
  return Math.max(bell(s, milk.from - 2, milk.to + 6), 0.6 * bell(s, espresso.from - 2, espresso.to + 6));
}

// ---------------------------------------------------------------- ice

export type Pose = { p: THREE.Vector3; q: THREE.Quaternion; scale: number };
export const newPose = (): Pose => ({ p: new THREE.Vector3(), q: new THREE.Quaternion(), scale: 1 });

/**
 * The cubes are let go from this height (world y), above the top of the
 * screen on every screen and framing (framing.ts: the top edge over the glass
 * stays under ~2.4): they fall in from above the page.
 */
export const ICE_START_Y = 2.75;
/** the bounce after the impact: two hops (svh, scene units) */
const HOPS = [
  { at: 0, dur: 2.4, h: 0.022 },
  { at: 2.4, dur: 1.3, h: 0.0055 },
] as const;

const Y = new THREE.Vector3(0, 1, 0);
const qa = new THREE.Quaternion();
const qb = new THREE.Quaternion();
const axis = new THREE.Vector3();

/** the stack floats once the drink covers ~90% of it, then rises with the level (softened) */
export function liftAt(s: number): number {
  // (round 4) the raft floats high enough that the top two cubes stand clear of the milk, as in the
  // product photo — from the new distance a 5 cm poke read as a white sliver, not ice
  const x = levelAt(s) - (ICE_TOP - 0.11);
  const k = 0.012;
  return x > 6 * k ? x : k * Math.log1p(Math.exp(x / k));
}

/** the floating ice turns slowly as a raft while the streams pour (radians about the glass's axis) */
export function raftTurnAt(s: number): number {
  return 0.2 * inOut(span(s, POUR.milk.from + 6, POUR.milk.to), 2) + 0.12 * inOut(span(s, POUR.espresso.from + 6, POUR.espresso.to), 2);
}

/** where cube i is at s (scale 0 before it drops) */
export function icePose(i: number, s: number, out: Pose): Pose {
  const c = ICE[i];
  const { from, hit } = c.drop;
  out.scale = s < from ? 0 : 1;
  out.p.set(c.pos[0], c.pos[1], c.pos[2]);
  out.q.set(c.quat[0], c.quat[1], c.quat[2], c.quat[3]);
  const fall = ICE_START_Y - c.pos[1];
  if (s < from) {
    out.p.y += fall;
    return out;
  }

  axis.set(c.tumble.axis[0], c.tumble.axis[1], c.tumble.axis[2]).normalize();
  if (s < hit) {
    // free fall from rest (gravity: the offset shrinks with t²), drifting in, tumbling at an even rate
    const t = (s - from) / (hit - from);
    out.p.y += fall * (1 - t * t);
    out.p.x += c.start[0] * (1 - t) * (1 - t);
    out.p.z += c.start[1] * (1 - t) * (1 - t);
    out.q.premultiply(qa.setFromAxisAngle(axis, c.tumble.angle * (1 - t)));
  } else {
    // the bounce: two shrinking hops, tipping a little while airborne
    const d = s - hit;
    let hop = 0;
    for (const h of HOPS) {
      const u = (d - h.at) / h.dur;
      if (u > 0 && u < 1) hop += h.h * 4 * u * (1 - u);
    }
    out.p.y += hop;
    if (hop > 0) out.q.premultiply(qa.setFromAxisAngle(axis, -3 * hop));

    // later cubes striking nearby make this one shiver
    for (let j = 0; j < ICE.length; j++) {
      const o = ICE[j];
      if (j === i || o.drop.hit <= hit) continue;
      const dd = s - o.drop.hit;
      if (dd < 0 || dd > 6) continue;
      const dx = c.pos[0] - o.pos[0];
      const dz = c.pos[2] - o.pos[2];
      const dist = Math.hypot(dx, dz, c.pos[1] - o.pos[1]);
      const near = clamp01(1 - dist / 0.4);
      if (near <= 0) continue;
      const k = (0.0022 * near * Math.exp(-dd / 1.3) * Math.sin(dd * 4)) / Math.max(1e-4, Math.hypot(dx, dz));
      out.p.x += dx * k;
      out.p.z += dz * k;
    }
  }

  // the drink lifts the stack; the streams make each cube bob a little
  const lift = liftAt(s);
  out.p.y += lift;
  const env = streamAt(s) * clamp01(lift / 0.03);
  if (env > 0) {
    out.p.y += 0.0028 * env * Math.sin(0.5 * s + c.seed * 6.283);
    axis.set(Math.cos(c.seed * 9), 0, Math.sin(c.seed * 9));
    out.q.premultiply(qb.setFromAxisAngle(axis, 0.02 * env * Math.sin(0.37 * s + c.seed * 4)));
  }

  // the raft turns about the glass's axis
  const turn = raftTurnAt(s);
  if (turn !== 0) {
    qa.setFromAxisAngle(Y, turn);
    out.p.applyQuaternion(qa);
    out.q.premultiply(qa);
  }
  return out;
}

// ---------------------------------------------------------------- the first impact's droplets

/** a few drops flicked off the first cube as it strikes: start (beside its foot), velocity per svh, radius */
const DROPS = [
  { at: [0.128, 0.02], v: [0.012, 0.07, 0.012], r: 0.0085 },
  { at: [0.1, 0.1], v: [0.008, 0.058, 0.02], r: 0.006 },
  { at: [0.03, 0.135], v: [-0.004, 0.064, 0.016], r: 0.0072 },
  { at: [0.12, -0.07], v: [0.01, 0.052, -0.012], r: 0.0055 },
  { at: [0.065, 0.125], v: [0.006, 0.075, 0.014], r: 0.0048 },
] as const;
export const DROP_COUNT = DROPS.length;
const G = 0.04;

/** drop k at s: a ballistic hop from the first cube's foot, then it sits and fades into the glass (scale → 0) */
export function dropPose(k: number, s: number, out: Pose): Pose {
  const d0 = DROPS[k];
  const cube = ICE[0];
  const d = s - cube.drop.hit;
  const x0 = cube.pos[0] + d0.at[0];
  const z0 = cube.pos[2] + d0.at[1];
  const y0 = floorAt(Math.hypot(x0, z0)) + d0.r;
  const flight = (2 * d0.v[1]) / G;
  const t = Math.min(Math.max(d, 0), flight);
  out.p.set(x0 + d0.v[0] * t, y0 + d0.v[1] * t - 0.5 * G * t * t, z0 + d0.v[2] * t);
  // it lands on the floor where it is (the dome is shallow)
  out.p.y = Math.max(out.p.y, floorAt(Math.hypot(out.p.x, out.p.z)) + d0.r * 0.6);
  out.q.identity();
  const flatten = d > flight ? 1 - 0.35 * span(d, flight, flight + 1) : 1;
  out.scale = d < 0 ? 0 : d0.r * flatten * (1 - span(d, flight + 1, flight + 4.5));
  return out;
}

// ---------------------------------------------------------------- where a stream lands

const ICE_POSES = ICE.map(() => newPose());
/** each cube's inverse rotation and bounding radius, for iceDistance (filled by icePoses) */
const ICE_INV = ICE.map(() => new THREE.Quaternion());
const ICE_BOUND = ICE.map((c) => Math.hypot(c.half[0], c.half[1], c.half[2]));
const local = new THREE.Vector3();

/** the ice's poses at s (shared scratch: valid until the next call) */
export function icePoses(s: number): readonly Pose[] {
  for (let i = 0; i < ICE.length; i++) {
    icePose(i, s, ICE_POSES[i]);
    ICE_INV[i].copy(ICE_POSES[i].q).invert();
  }
  return ICE_POSES;
}

/** signed distance from a glass-local point to the nearest cube (poses from icePoses) */
export function iceDistance(poses: readonly Pose[], x: number, y: number, z: number): number {
  let d = 1e3;
  for (let i = 0; i < ICE.length; i++) {
    const pose = poses[i];
    if (pose.scale <= 0) continue;
    const c = ICE[i];
    local.set(x - pose.p.x, y - pose.p.y, z - pose.p.z);
    // the bounding sphere's distance is a lower bound: a cube that cannot be nearer is skipped
    if (local.length() - ICE_BOUND[i] >= d) continue;
    local.applyQuaternion(ICE_INV[i]);
    d = Math.min(d, sdRoundBox(local.x, local.y, local.z, c.half[0], c.half[1], c.half[2], c.round));
  }
  return d;
}

export type Impact = { y: number; nx: number; ny: number; nz: number; onIce: boolean };

/**
 * The first surface a vertical stream at (x, z) meets at s: the top of the ice
 * or the drink, whichever is higher (normal: the surface's, for the splash).
 */
export function impactAt(s: number, x: number, z: number, out: Impact): Impact {
  const poses = icePoses(s);
  const level = levelAt(s);
  // march down from above the stack to the drink's surface: a step of the distance itself can never
  // enter a cube (it is exact), so only near a surface does it fall back to small fixed steps
  let above = 1.3;
  let hit = -1;
  for (let y = above; y > level; ) {
    const d = iceDistance(poses, x, y, z);
    if (d < 0) {
      hit = y;
      break;
    }
    above = y;
    y -= Math.max(d, 0.004);
  }
  if (hit < 0) {
    out.y = level;
    out.nx = 0;
    out.ny = 1;
    out.nz = 0;
    out.onIce = false;
    return out;
  }
  let hi = above;
  let lo = hit;
  for (let k = 0; k < 14; k++) {
    const mid = (hi + lo) / 2;
    if (iceDistance(poses, x, mid, z) < 0) lo = mid;
    else hi = mid;
  }
  out.y = hi;
  const e = 0.002;
  const gx = iceDistance(poses, x + e, hi, z) - iceDistance(poses, x - e, hi, z);
  const gy = iceDistance(poses, x, hi + e, z) - iceDistance(poses, x, hi - e, z);
  const gz = iceDistance(poses, x, hi, z + e) - iceDistance(poses, x, hi, z - e);
  const len = Math.hypot(gx, gy, gz) || 1;
  out.nx = gx / len;
  out.ny = gy / len;
  out.nz = gz / len;
  out.onIce = true;
  return out;
}
