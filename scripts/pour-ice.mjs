// The pour's ice, decided offline.
//
//   npm run pour:ice
//
// 1. Drops each cube, in order, straight down into the glass at the x, z and
//    orientation chosen below, and keeps the lowest height where it touches
//    nothing (the floor, the wall or the cubes already in): a real resting
//    stack, with a small gap so the cubes never share a pixel. Writes
//    src/three/pour/ice-rest.ts (never edit that by hand).
// 2. Replays the whole pour from src/three/pour/motion.ts (the same code the
//    scene runs): every cube and drop at every 0.2 svh, against each other and
//    the glass. Fails (exit 1) if anything ever overlaps or leaves the glass.
//
// Plain Node (24+ strips the TypeScript types): no bundler, no browser.

import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as THREE from "three";

import { glassClearance, roundedCubeGrid, sdRoundBox } from "../src/three/pour/ice-shape.ts";

const OUT = fileURLToPath(new URL("../src/three/pour/ice-rest.ts", import.meta.url));

/** the gap kept between cubes and from the glass when they settle (scene units: 1 ≈ 10 cm) */
const GAP = 0.011;
const GLASS_GAP = 0.004;

// Hand-chosen: size (half extents), edge radius, where it drops (x, z), its
// orientation (degrees), when it drops and strikes (svh), its tumble while it
// falls (axis, degrees) and the sideways drift it falls in with (x, z).
const CUBES = [
  // the floor: two cubes side by side, not quite square to each other
  { half: [0.095, 0.094, 0.096], round: 0.03, x: -0.1014, z: 0.0179, rot: [0, 10, 0], drop: [124, 134], tumble: [[0.6, 0, 0.8], 70], start: [0.05, -0.03] },
  { half: [0.094, 0.096, 0.095], round: 0.032, x: 0.116, z: -0.03, rot: [0, 24, 4], drop: [133, 143], tumble: [[-0.4, 0.3, 0.86], 85], start: [-0.04, 0.02] },
  // across both, off to one side and tipped; another leaning beside it on the second cube
  { half: [0.097, 0.093, 0.095], round: 0.03, x: -0.07, z: 0.015, rot: [14, 96, -9], drop: [143, 153], tumble: [[0.2, 0.9, 0.3], 60], start: [0.03, 0.04] },
  { half: [0.094, 0.095, 0.093], round: 0.031, x: 0.16, z: 0.0, rot: [-13, 21, 17], drop: [152, 162], tumble: [[0.7, 0.1, -0.7], 75], start: [-0.04, 0.02] },
  // the third layer, jumbled
  { half: [0.096, 0.094, 0.095], round: 0.029, x: -0.1, z: -0.04, rot: [19, -36, 12], drop: [161, 171], tumble: [[-0.5, 0.4, 0.75], 80], start: [0.05, 0.02] },
  { half: [0.093, 0.096, 0.094], round: 0.033, x: 0.11, z: 0.07, rot: [-17, 63, -22], drop: [170, 180], tumble: [[0.3, -0.5, 0.8], 65], start: [-0.02, -0.04] },
];

// ---------------------------------------------------------------- geometry helpers

const grid = roundedCubeGrid(3, 3);
const POINTS = grid.c.length / 3;

/** the cube's surface points in world space for this matrix */
function surface(cube, matrix, out) {
  const [hx, hy, hz] = cube.half;
  const r = cube.round;
  const e = matrix.elements;
  for (let i = 0; i < POINTS; i++) {
    const x = grid.c[i * 3] * (hx - r) + grid.n[i * 3] * r;
    const y = grid.c[i * 3 + 1] * (hy - r) + grid.n[i * 3 + 1] * r;
    const z = grid.c[i * 3 + 2] * (hz - r) + grid.n[i * 3 + 2] * r;
    out[i * 3] = e[0] * x + e[4] * y + e[8] * z + e[12];
    out[i * 3 + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
    out[i * 3 + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
  }
  return out;
}

/** smallest distance from points (world) to a cube placed by matrix (inverse given) */
function minToCube(points, cube, inverse) {
  const e = inverse.elements;
  let min = Infinity;
  for (let i = 0; i < POINTS; i++) {
    const x = points[i * 3];
    const y = points[i * 3 + 1];
    const z = points[i * 3 + 2];
    const lx = e[0] * x + e[4] * y + e[8] * z + e[12];
    const ly = e[1] * x + e[5] * y + e[9] * z + e[13];
    const lz = e[2] * x + e[6] * y + e[10] * z + e[14];
    const d = sdRoundBox(lx, ly, lz, cube.half[0], cube.half[1], cube.half[2], cube.round);
    if (d < min) min = d;
  }
  return min;
}

function minToGlass(points) {
  let min = Infinity;
  for (let i = 0; i < POINTS; i++) {
    const y = points[i * 3 + 1];
    if (y > 1.5) continue; // still above the glass
    const d = glassClearance(points[i * 3], y, points[i * 3 + 2]);
    if (d < min) min = d;
  }
  return min;
}

const reach = (cube) => Math.hypot(...cube.half);

// ---------------------------------------------------------------- 1. settle

const placed = [];
for (const [index, spec] of CUBES.entries()) {
  const q = new THREE.Quaternion().setFromEuler(
    new THREE.Euler(...spec.rot.map((d) => THREE.MathUtils.degToRad(d)), "YXZ"),
  );
  const pos = new THREE.Vector3(spec.x, 1.4, spec.z);
  const matrix = new THREE.Matrix4();
  const inverse = new THREE.Matrix4();
  const pts = new Float32Array(POINTS * 3);

  const clearAt = (y) => {
    pos.y = y;
    matrix.compose(pos, q, new THREE.Vector3(1, 1, 1));
    inverse.copy(matrix).invert();
    surface(spec, matrix, pts);
    if (minToGlass(pts) < GLASS_GAP) return false;
    for (const other of placed) {
      if (pos.distanceTo(other.pos) > reach(spec) + reach(other.spec) + GAP) continue;
      if (minToCube(pts, other.spec, other.inverse) < GAP) return false;
      if (minToCube(other.points, spec, inverse) < GAP) return false;
    }
    return true;
  };

  // lower it until it touches something, then home in on the contact
  let free = 1.4;
  let hit = free;
  while (hit > 0 && clearAt(hit)) {
    free = hit;
    hit -= 0.003;
  }
  if (hit <= 0) throw new Error(`cube ${index} fell through`);
  for (let k = 0; k < 24; k++) {
    const mid = (free + hit) / 2;
    if (clearAt(mid)) free = mid;
    else hit = mid;
  }
  clearAt(free);
  placed.push({ spec, pos: pos.clone(), q: q.clone(), inverse: inverse.clone(), points: pts.slice() });
  console.log(`cube ${index + 1}: rests at y ${free.toFixed(4)}`);
}

let top = 0;
for (const p of placed) for (let i = 0; i < POINTS; i++) top = Math.max(top, p.points[i * 3 + 1]);

const f = (x) => Number(x.toFixed(5));
const rows = placed.map((p, i) => {
  const s = p.spec;
  return `  {
    half: [${s.half.join(", ")}],
    round: ${s.round},
    pos: [${[p.pos.x, p.pos.y, p.pos.z].map(f).join(", ")}],
    quat: [${[p.q.x, p.q.y, p.q.z, p.q.w].map(f).join(", ")}],
    drop: { from: ${s.drop[0]}, hit: ${s.drop[1]} },
    tumble: { axis: [${s.tumble[0].join(", ")}], angle: ${f(THREE.MathUtils.degToRad(s.tumble[1]))} },
    start: [${s.start.join(", ")}],
    seed: ${f((i * 0.618034 + 0.17) % 1)},
  },`;
});
writeFileSync(
  OUT,
  `// Generated by scripts/pour-ice.mjs (npm run pour:ice) — do not edit by hand.
// Where each ice cube rests in the empty glass, found by dropping it in; the
// motion around these poses is src/three/pour/motion.ts.

export type IceRest = {
  /** half extents and edge radius (scene units) */
  half: readonly [number, number, number];
  round: number;
  pos: readonly [number, number, number];
  quat: readonly [number, number, number, number];
  /** svh: when it is let go above the glass, when it strikes */
  drop: { from: number; hit: number };
  /** its tumble while falling: axis, radians */
  tumble: { axis: readonly [number, number, number]; angle: number };
  /** the sideways drift it falls in with (x, z) */
  start: readonly [number, number];
  seed: number;
};

export const ICE: readonly IceRest[] = [
${rows.join("\n")}
];

/** the highest point of the settled stack (y) */
export const ICE_TOP = ${f(top)};
`,
);
console.log(`wrote ${OUT} (top of the stack: y ${top.toFixed(3)})`);

// ---------------------------------------------------------------- 2. replay

const { icePose, dropPose, newPose, DROP_COUNT } = await import("../src/three/pour/motion.ts");
const pose = newPose();
const mats = CUBES.map(() => ({ m: new THREE.Matrix4(), inv: new THREE.Matrix4(), pts: new Float32Array(POINTS * 3), on: false, pos: new THREE.Vector3() }));
let worstCubes = { d: Infinity, s: 0, pair: "" };
let worstGlass = { d: Infinity, s: 0, cube: 0 };
let worstDrop = { d: Infinity, s: 0, what: "" };
const one = new THREE.Vector3(1, 1, 1);
for (let s = 100; s <= 720; s += 0.2) {
  for (let i = 0; i < CUBES.length; i++) {
    icePose(i, s, pose);
    const m = mats[i];
    m.on = pose.scale > 0;
    if (!m.on) continue;
    m.pos.copy(pose.p);
    m.m.compose(pose.p, pose.q, one);
    m.inv.copy(m.m).invert();
    surface(CUBES[i], m.m, m.pts);
    const g = minToGlass(m.pts);
    if (g < worstGlass.d) worstGlass = { d: g, s, cube: i + 1 };
  }
  for (let i = 0; i < CUBES.length; i++) {
    for (let j = i + 1; j < CUBES.length; j++) {
      const a = mats[i];
      const b = mats[j];
      if (!a.on || !b.on || a.pos.distanceTo(b.pos) > reach(CUBES[i]) + reach(CUBES[j]) + 0.02) continue;
      const d = Math.min(minToCube(a.pts, CUBES[j], b.inv), minToCube(b.pts, CUBES[i], a.inv));
      if (d < worstCubes.d) worstCubes = { d, s, pair: `${i + 1}-${j + 1}` };
    }
  }
  for (let k = 0; k < DROP_COUNT; k++) {
    dropPose(k, s, pose);
    if (pose.scale <= 1e-4) continue;
    const g = glassClearance(pose.p.x, pose.p.y, pose.p.z) - pose.scale * 0.6;
    if (g < worstDrop.d) worstDrop = { d: g, s, what: `drop ${k + 1} / glass` };
    for (let i = 0; i < CUBES.length; i++) {
      const m = mats[i];
      if (!m.on) continue;
      const l = pose.p.clone().applyMatrix4(m.inv);
      const d = sdRoundBox(l.x, l.y, l.z, ...CUBES[i].half, CUBES[i].round) - pose.scale;
      if (d < worstDrop.d) worstDrop = { d, s, what: `drop ${k + 1} / cube ${i + 1}` };
    }
  }
}
console.log(`closest cubes: ${worstCubes.d.toFixed(4)} (cubes ${worstCubes.pair} at s ${worstCubes.s.toFixed(1)})`);
console.log(`closest to the glass: ${worstGlass.d.toFixed(4)} (cube ${worstGlass.cube} at s ${worstGlass.s.toFixed(1)})`);
console.log(`closest drop: ${worstDrop.d.toFixed(4)} (${worstDrop.what} at s ${worstDrop.s.toFixed(1)})`);
if (worstCubes.d < 0 || worstGlass.d < 0 || worstDrop.d < 0) {
  console.error("FAIL: something overlaps during the pour");
  process.exit(1);
}
console.log("ok: nothing overlaps at any scroll position");
