import { GLASS, innerRadius } from "./glass-shape.ts";

// The ice's shape and the glass's inside, as plain math: shared by the scene
// (ice.tsx builds its geometry from the grid) and by the offline script that
// drops the cubes into the glass and proves they never overlap
// (scripts/pour-ice.mjs, run with plain `node`: so this file imports only
// .ts files by full name and "three", never the @/ alias).

/** the inner floor's height at distance rr from the axis: the slight dome, then the fillet up into the wall */
export function floorAt(rr: number): number {
  const { base, fillet, dome } = GLASS;
  const rf = innerRadius(base + fillet) - fillet;
  if (rr <= rf) return base + dome * (1 - (rr / rf) ** 2);
  const d = Math.min(rr - rf, fillet);
  return base + fillet - Math.sqrt(fillet * fillet - d * d);
}

/** how far a point is inside the glass's hollow (negative: inside the glass itself) */
export function glassClearance(x: number, y: number, z: number): number {
  const rr = Math.hypot(x, z);
  const top = GLASS.height - GLASS.bead;
  // above the rim: the bead's inner edge is the narrowest point
  const wall = (y < top ? innerRadius(y) : innerRadius(top) - 0.006) - rr;
  return Math.min(wall, y - floorAt(rr));
}

/** signed distance from a point (in the cube's own frame) to a rounded box: half extents h, edge radius r */
export function sdRoundBox(px: number, py: number, pz: number, hx: number, hy: number, hz: number, r: number): number {
  const qx = Math.abs(px) - (hx - r);
  const qy = Math.abs(py) - (hy - r);
  const qz = Math.abs(pz) - (hz - r);
  const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0));
  const inside = Math.min(Math.max(qx, qy, qz), 0);
  return outside + inside - r;
}

/**
 * A rounded cube as six face grids. Per vertex: `c`, a point of the inner box
 * (−1..1 on every axis) and `n`, the surface normal. A cube with half extents
 * h and edge radius r puts the vertex at c·(h − r) + n·r, exactly the surface
 * sdRoundBox describes. Each face owns half of every rounded edge (45°), so
 * neighbouring faces meet on the same vertices: no cracks.
 */
export function roundedCubeGrid(flat = 4, band = 4): { c: Float32Array; n: Float32Array; index: number[] } {
  // along one face axis: the band's angles (−45°..0), the flat part, the band again (0..45°)
  const steps: { t: number; a: number }[] = [];
  for (let j = band; j >= 1; j--) steps.push({ t: -1, a: -(j / band) * (Math.PI / 4) });
  for (let k = 0; k <= flat; k++) steps.push({ t: -1 + (2 * k) / flat, a: 0 });
  for (let j = 1; j <= band; j++) steps.push({ t: 1, a: (j / band) * (Math.PI / 4) });
  const m = steps.length;

  const faces: [number, number, number][] = [
    [0, 1, 2],
    [1, 2, 0],
    [2, 0, 1],
  ];
  const c: number[] = [];
  const n: number[] = [];
  const index: number[] = [];
  for (const [axis, ua, va] of faces) {
    for (const sign of [1, -1]) {
      const start = c.length / 3;
      for (let i = 0; i < m; i++) {
        for (let j = 0; j < m; j++) {
          const u = steps[i];
          const v = steps[j];
          const cv = [0, 0, 0];
          const nv = [0, 0, 0];
          cv[axis] = sign;
          cv[ua] = u.t;
          cv[va] = v.t;
          nv[axis] = sign;
          nv[ua] = Math.tan(u.a);
          nv[va] = Math.tan(v.a);
          const len = Math.hypot(nv[0], nv[1], nv[2]);
          c.push(cv[0], cv[1], cv[2]);
          n.push(nv[0] / len, nv[1] / len, nv[2] / len);
        }
      }
      for (let i = 0; i < m - 1; i++) {
        for (let j = 0; j < m - 1; j++) {
          const a = start + i * m + j;
          const b = a + m;
          // outward winding: (u, v, axis) is right-handed for sign +1
          if (sign > 0) index.push(a, b, a + 1, a + 1, b, b + 1);
          else index.push(a, a + 1, b, a + 1, b + 1, b);
        }
      }
    }
  }
  return { c: new Float32Array(c), n: new Float32Array(n), index };
}
