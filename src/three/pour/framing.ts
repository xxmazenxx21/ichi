import * as THREE from "three";

import { irisAt } from "./choreo";
import { GLASS } from "./glass-shape";
import { easeOut, inOut, mix, span } from "./motion";

// The pour's camera (round 4): a product on a table. The whole glass — rim,
// base and the floor under it — is on screen at every moment of the pour, on
// every screen, with clean dark backdrop above the rim for the ice and the
// streams to fall through.
//
// How: the camera's distance is solved every frame from the glass's real
// projection (its rim and base circles), so the glass takes a set share of the
// screen's height (narrower phones: never more than a set share of the width),
// and a lens shift (an off-axis frustum, like a view camera's rise and fall)
// puts it where the composition wants it — independent of where the camera
// orbits. The camera's life (a slow orbit, a slow push, a little drift) is
// small by construction: the glass can never leave the frame.
//
// The three options of the round-4 brief are one config each (FRAMINGS);
// FRAMING picks the one the page uses. `?framing=A|B|C` overrides it for a
// review (dev and production, like `?quality=`).

export type FramingId = "A" | "B" | "C";

export type Framing = {
  /** camera elevation above the glass's middle (degrees) */
  el: number;
  /** 1: the camera aims at the glass (its verticals converge a little); 0: the camera stays level and the shift lens frames the glass (verticals stay straight) */
  tilt: number;
  fov: number;
  /** the glass's height on screen (rim to base), as a share of the screen's height */
  height: number;
  /** ...but never wider than this share of the screen's width (portrait phones) */
  maxWidth: number;
  /** where the rim's top sits: share of the screen's height from the top (the clean backdrop above it) */
  top: number;
  /**
   * (round 5) landscape screens (desktop, landscape phones): a bigger glass. Blended in by the screen's
   * aspect (`landscapeAt`), so a resize grows or shrinks it smoothly — never a jump at a breakpoint.
   */
  landscape?: { height: number; top: number };
};

export const FRAMINGS: Record<FramingId, Framing> = {
  // A: farther back, the glass in the middle — even margins above and below
  A: { el: 9, tilt: 1, fov: 26, height: 0.5, maxWidth: 0.6, top: 0.26 },
  // B: farther back, the glass low — a tall sky for the pours, the floor close under it
  B: { el: 10, tilt: 1, fov: 26, height: 0.47, maxWidth: 0.58, top: 0.37 },
  // C: a product photographer's shift lens — the camera a little higher and level, the frame shifted down:
  // the glass's verticals stay straight, the drink's surface shows, the glass sits a little low
  // (round 5) on landscape screens the glass is ~60% of the height (65% at the espresso's push), its rim
  // 23.5% from the top (≥ 22% with the drift): still clean backdrop above it, the base and its shadow
  // clear of the bottom edge
  C: { el: 15, tilt: 0, fov: 24, height: 0.48, maxWidth: 0.58, top: 0.32, landscape: { height: 0.6, top: 0.235 } },
};

/** a smoothstep of the screen's aspect across [a, b] */
function smoothAspect(aspect: number, a: number, b: number) {
  const t = Math.min(1, Math.max(0, (aspect - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** 0 → 1: how much of the framing's landscape size a screen of this aspect gets (≤ 1.05 none, ≥ 1.3 all of it) */
export const landscapeAt = (aspect: number) => smoothAspect(aspect, 1.05, 1.3);

/** the framing the page uses */
export const FRAMING: FramingId = "C";

function pickFraming(): Framing {
  const asked = new URLSearchParams(window.location.search).get("framing")?.toUpperCase();
  return FRAMINGS[(asked === "A" || asked === "B" || asked === "C" ? asked : FRAMING) as FramingId];
}

export const framing: Framing = pickFraming();

/** the point the camera orbits: the glass's middle */
const AIM_Y = GLASS.height / 2;
/** the rim's outer radius and top (the bead) */
export const RIM_R = GLASS.r1 + 0.658 * GLASS.bead;
const RIM_Y = GLASS.height;

// ---------------------------------------------------------------- the camera's life

type LifeKey = { s: number; az: number; el: number; push: number; drift: number };

/**
 * Small and slow (round-4 brief): the orbit stays within 13°, the push within
 * 8%, the drift within 1% of the screen. A smooth spline through the keys:
 * the camera never stops dead at a key.
 */
const LIFE: LifeKey[] = [
  { s: 112, az: -8, el: 0, push: 1, drift: 0 },
  // the ice: a slow push as the cubes land
  { s: 182, az: -4, el: 0.6, push: 1.05, drift: 0.004 },
  { s: 214, az: -2, el: 0.4, push: 1.02, drift: 0 },
  // the milk: around to the right and a touch higher, over the filling glass
  { s: 300, az: 3, el: 1.6, push: 1.05, drift: -0.004 },
  { s: 334, az: 4, el: 1.6, push: 1.03, drift: 0 },
  // the espresso: the slowest push, the money shot
  { s: 470, az: -2, el: 0.4, push: 1.08, drift: 0.008 },
  { s: 532, az: -6, el: 0.6, push: 1.02, drift: 0 },
  // the finish: the glass turns under the sweep, the camera eases left
  { s: 580, az: -9, el: 1, push: 1, drift: 0 },
];

const lifeOut = { az: 0, el: 0, push: 1, drift: 0 };

/** cubic Hermite through the keys, tangents from the neighbours (zero at the ends) */
function lifeAt(s: number) {
  const k = LIFE;
  if (s <= k[0].s) return Object.assign(lifeOut, { az: k[0].az, el: k[0].el, push: k[0].push, drift: k[0].drift });
  const last = k[k.length - 1];
  if (s >= last.s) return Object.assign(lifeOut, { az: last.az, el: last.el, push: last.push, drift: last.drift });
  let i = 0;
  while (s >= k[i + 1].s) i++;
  const a = k[i];
  const b = k[i + 1];
  const h = b.s - a.s;
  const t = (s - a.s) / h;
  const t2 = t * t;
  const t3 = t2 * t;
  const h00 = 2 * t3 - 3 * t2 + 1;
  const h10 = t3 - 2 * t2 + t;
  const h01 = -2 * t3 + 3 * t2;
  const h11 = t3 - t2;
  const tangent = (j: number, key: keyof Omit<LifeKey, "s">) => {
    if (j <= 0 || j >= k.length - 1) return 0;
    return (k[j + 1][key] - k[j - 1][key]) / (k[j + 1].s - k[j - 1].s);
  };
  for (const key of ["az", "el", "push", "drift"] as const) {
    lifeOut[key] = h00 * a[key] + h10 * h * tangent(i, key) + h01 * b[key] + h11 * h * tangent(i + 1, key);
  }
  return lifeOut;
}

// ---------------------------------------------------------------- the solver

export type CameraPose = {
  position: THREE.Vector3;
  /** radians: yaw about y (the camera's azimuth), pitch (negative looks down) */
  yaw: number;
  pitch: number;
  fov: number;
  /** the lens shift, in NDC (projection matrix elements 8 and 9) */
  shiftX: number;
  shiftY: number;
};

export const newCameraPose = (): CameraPose => ({ position: new THREE.Vector3(), yaw: 0, pitch: 0, fov: 30, shiftX: 0, shiftY: 0 });

/** what must stay in frame: the glass's rim and base circles */
const GLASS_POINTS: THREE.Vector3[] = [];
for (let i = 0; i < 16; i++) {
  const a = (i / 16) * Math.PI * 2;
  GLASS_POINTS.push(new THREE.Vector3(Math.sin(a) * RIM_R, RIM_Y, Math.cos(a) * RIM_R));
  GLASS_POINTS.push(new THREE.Vector3(Math.sin(a) * GLASS.r0, 0, Math.cos(a) * GLASS.r0));
}

type Shot = { dist: number; shiftX: number; shiftY: number };
const shotA: Shot = { dist: 0, shiftX: 0, shiftY: 0 };

const rot = new THREE.Matrix4();
const qCam = new THREE.Quaternion();
const euler = new THREE.Euler(0, 0, 0, "YXZ");
const right = new THREE.Vector3();
const up = new THREE.Vector3();
const fwd = new THREE.Vector3();
const rel = new THREE.Vector3();
const pos = new THREE.Vector3();
const solveDir = new THREE.Vector3();

function basis(yaw: number, pitch: number) {
  euler.set(pitch, yaw, 0, "YXZ");
  qCam.setFromEuler(euler);
  rot.makeRotationFromQuaternion(qCam);
  rot.extractBasis(right, up, fwd);
  // the camera looks down its −z
  fwd.negate();
}

/** the subject's extents in unshifted NDC for a camera at `pos` with the current basis */
function extents(points: readonly THREE.Vector3[], tanY: number, aspect: number) {
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  for (const p of points) {
    rel.subVectors(p, pos);
    const depth = Math.max(1e-3, rel.dot(fwd));
    const x = rel.dot(right) / (depth * tanY * aspect);
    const y = rel.dot(up) / (depth * tanY);
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  return { x0, x1, y0, y1 };
}

/**
 * Solve the distance along the orbit (az, el about the aim point) that gives
 * the subject `height` of the screen's height (at most `maxWidth` of its
 * width), then the lens shift that puts its top at `top` and its centre at
 * the screen's centre.
 */
function solveShot(points: readonly THREE.Vector3[], az: number, el: number, yaw: number, pitch: number, fov: number, aspect: number, height: number, maxWidth: number, top: number, out: Shot) {
  basis(yaw, pitch);
  const tanY = Math.tan((fov * Math.PI) / 360);
  const dir = solveDir.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
  let dist = 4;
  let e = extents(points, tanY, aspect);
  for (let i = 0; i < 6; i++) {
    pos.set(0, AIM_Y, 0).addScaledVector(dir, dist);
    e = extents(points, tanY, aspect);
    const h = (e.y1 - e.y0) / 2;
    const w = (e.x1 - e.x0) / 2;
    // the size on screen goes as 1 / distance: step there (a few steps settle the perspective)
    const k = Math.max(h / height, w / maxWidth);
    if (Math.abs(k - 1) < 1e-4) break;
    dist *= k;
  }
  out.dist = dist;
  out.shiftX = (e.x0 + e.x1) / 2;
  out.shiftY = e.y1 - (1 - 2 * top);
}

// ---------------------------------------------------------------- the pose at s

export type Iris = {
  /** the lens's centre in the View (CSS px from the View's top-left) and radius (CSS px) */
  x: number;
  y: number;
  radius: number;
  width: number;
  height: number;
};

const DEG = Math.PI / 180;
const DIVE_AZ = -18 * DEG;
const DIVE_FOV = 30;
/** the camera is level with the rim's plane here at the end of the dive... */
const SWING_FROM = 45;
/** ...and settled in the wide shot here (the first cube falls at ~124) */
const SWING_TO = 112;

type Wide = { az: number; el: number; yaw: number; pitch: number; fov: number; shot: Shot };
const wideOut: Wide = { az: 0, el: 0, yaw: 0, pitch: 0, fov: 30, shot: { dist: 0, shiftX: 0, shiftY: 0 } };

/** the wide shot at s (after the swing): the framing and its life */
function wideAt(s: number, aspect: number, out: Wide): Wide {
  const life = lifeAt(s);
  const f = framing;
  const az = life.az * DEG;
  const el = (f.el + life.el) * DEG;
  const yaw = az;
  const pitch = -el * f.tilt;
  // portrait → landscape: the glass grows and rises (blended by the aspect, no breakpoint)
  const wide = f.landscape ? landscapeAt(aspect) : 0;
  const baseHeight = f.landscape ? mix(f.height, f.landscape.height, wide) : f.height;
  const baseTop = f.landscape ? mix(f.top, f.landscape.top, wide) : f.top;
  const height = baseHeight * life.push;
  const maxWidth = f.maxWidth * life.push;
  const top = baseTop - life.drift;
  solveShot(GLASS_POINTS, az, el, yaw, pitch, f.fov, aspect, height, maxWidth, top, shotA);
  out.az = az;
  out.el = el;
  out.yaw = yaw;
  out.pitch = pitch;
  out.fov = f.fov;
  out.shot.dist = shotA.dist;
  out.shot.shiftX = shotA.shiftX;
  out.shot.shiftY = shotA.shiftY;
  return out;
}

const wideEnd: Wide = { az: 0, el: 0, yaw: 0, pitch: 0, fov: 30, shot: { dist: 0, shiftX: 0, shiftY: 0 } };
const orbitDir = new THREE.Vector3();

/** the rim's share of the lens's radius in the dive: a ring of glass inside the lens, the studio's floor around it */
const RIM_IN_LENS = 0.8;

/** the dive: straight down the glass's axis, the rim a ring just inside the lens, the lit floor of the glass at its heart */
function diveAt(s: number, iris: Iris | null, out: Wide): Wide {
  const tanY = Math.tan((DIVE_FOV * Math.PI) / 360);
  const r = iris ? Math.max(iris.radius, 4) * RIM_IN_LENS : 0;
  const k = irisAt(Math.min(s, SWING_FROM));
  // the height above the rim at which the rim's radius on screen is the lens's
  const h = iris ? (RIM_R * iris.height) / (2 * tanY * r) : mix(6, 0.7, k);
  out.az = DIVE_AZ;
  out.el = 90 * DEG;
  out.yaw = DIVE_AZ;
  out.pitch = -90 * DEG + 1e-4;
  out.fov = DIVE_FOV;
  out.shot.dist = RIM_Y + h - AIM_Y;
  // the glass's axis where the lens's centre is
  out.shot.shiftX = iris ? -((2 * iris.x) / iris.width - 1) : 0;
  out.shot.shiftY = iris ? -(1 - (2 * iris.y) / iris.height) : 0;
  return out;
}

const diveEnd: Wide = { az: 0, el: 0, yaw: 0, pitch: 0, fov: 30, shot: { dist: 0, shiftX: 0, shiftY: 0 } };

/**
 * The camera at s. `iris`: the lens on screen while it opens (null once open
 * or when the hero's cup is unknown). `lastIris`: the lens's final radius, the
 * dive's end (the swing starts from there).
 */
export function cameraPoseAt(s: number, aspect: number, iris: Iris | null, lastIris: Iris | null, out: CameraPose): CameraPose {
  let p: Wide;
  if (s < SWING_FROM) {
    p = diveAt(s, iris, diveEnd);
  } else if (s < SWING_TO) {
    // up and away from the mouth first, then around and down to the table: the distance leads, the elevation follows
    diveAt(SWING_FROM, lastIris, diveEnd);
    wideAt(SWING_TO, aspect, wideEnd);
    const t = span(s, SWING_FROM, SWING_TO);
    const tDist = easeOut(inOut(t, 1.4), 2.2);
    const tEl = inOut(t, 2.3);
    p = wideOut;
    p.az = mix(diveEnd.az, wideEnd.az, tEl);
    p.el = mix(diveEnd.el, wideEnd.el, tEl);
    p.yaw = mix(diveEnd.yaw, wideEnd.yaw, tEl);
    p.pitch = mix(diveEnd.pitch, wideEnd.pitch, tEl);
    p.fov = mix(diveEnd.fov, wideEnd.fov, tDist);
    // the distance in log space: the rise reads even, from a few cm to the wide shot
    p.shot.dist = Math.exp(mix(Math.log(diveEnd.shot.dist), Math.log(wideEnd.shot.dist), tDist));
    p.shot.shiftX = mix(diveEnd.shot.shiftX, wideEnd.shot.shiftX, tEl);
    p.shot.shiftY = mix(diveEnd.shot.shiftY, wideEnd.shot.shiftY, tEl);
  } else {
    p = wideAt(s, aspect, wideOut);
  }
  orbitDir.set(Math.sin(p.az) * Math.cos(p.el), Math.sin(p.el), Math.cos(p.az) * Math.cos(p.el));
  out.position.set(0, AIM_Y, 0).addScaledVector(orbitDir, p.shot.dist);
  out.yaw = p.yaw;
  out.pitch = p.pitch;
  out.fov = p.fov;
  out.shiftX = p.shot.shiftX;
  out.shiftY = p.shot.shiftY;
  return out;
}

/** put the pose on a camera: position, orientation, projection with the lens shift */
export function applyCameraPose(camera: THREE.PerspectiveCamera, pose: CameraPose, aspect: number) {
  camera.position.copy(pose.position);
  euler.set(pose.pitch, pose.yaw, 0, "YXZ");
  camera.quaternion.setFromEuler(euler);
  camera.fov = pose.fov;
  camera.aspect = aspect;
  camera.near = 0.05;
  camera.far = 80;
  camera.updateProjectionMatrix();
  const e = camera.projectionMatrix.elements;
  e[8] = pose.shiftX;
  e[9] = pose.shiftY;
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  camera.updateMatrixWorld();
}

const clip = new THREE.Vector4();
const clipB = new THREE.Vector4();
const viewProj = new THREE.Matrix4();

/**
 * The height where the vertical line at world (x, z) leaves the top of the
 * screen (plus `margin` in NDC above it): where a stream or a cube must come
 * from to fall in from above the screen.
 */
export function topEdgeY(camera: THREE.PerspectiveCamera, x: number, z: number, margin = 0.04): number {
  viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  clip.set(x, 0, z, 1).applyMatrix4(viewProj);
  clipB.set(x, 1, z, 1).applyMatrix4(viewProj);
  // ndc y(y) = (a + b·y) / (c + d·y) = 1 + margin
  const a = clip.y;
  const b = clipB.y - clip.y;
  const c = clip.w;
  const d = clipB.w - clip.w;
  const target = 1 + margin;
  const den = b - target * d;
  if (Math.abs(den) < 1e-6) return 10;
  return (target * c - a) / den;
}
