import * as THREE from "three";

// The glass, in scene units (1 ≈ 10 cm), standing on the floor at the origin.
// Proportions from the reference product photo: height ≈
// 1.65 × the top width, bottom ≈ 0.65 × the top, straight tapered walls, a
// rolled rim. Built here as a lathe with real wall thickness and a thick base.

export const GLASS = {
  height: 1.32,
  /** outer radius at the floor and just under the rim */
  r0: 0.262,
  r1: 0.398,
  wall: 0.011,
  /** the solid base: the inner floor sits this high */
  base: 0.075,
  /** the rolled rim's bead */
  bead: 0.016,
  /** the rounded corner where the inner wall meets the floor */
  fillet: 0.03,
  /** how much the inner floor bulges up in the middle */
  dome: 0.004,
} as const;

/** outer radius of the straight wall at height y */
export function outerRadius(y: number): number {
  return GLASS.r0 + ((GLASS.r1 - GLASS.r0) * y) / GLASS.height;
}

/** inner radius (where the liquid touches the glass) at height y */
export function innerRadius(y: number): number {
  return outerRadius(y) - GLASS.wall;
}

/** surface kinds, written per vertex (aSurf): the shaders treat each a little differently */
export const SURF = { bottom: 0, outer: 1, bead: 2, inner: 3, floor: 4 } as const;

type ProfilePoint = { r: number; y: number; surf: number };

/** the closed profile: bottom centre → out → up the outside → over the bead → down the inside → inner floor centre */
export function glassProfile(): ProfilePoint[] {
  const { height: H, r0, r1, base, bead } = GLASS;
  const pts: ProfilePoint[] = [];
  const push = (r: number, y: number, surf: number) => pts.push({ r: Math.max(r, 1e-4), y, surf });

  // the underside: a shallow recess, then a rounded foot
  const foot = 0.022;
  for (let i = 0; i <= 6; i++) push((i / 6) * (r0 - foot), 0.004 * (1 - i / 6) ** 2, SURF.bottom);
  for (let i = 1; i <= 6; i++) {
    const a = -Math.PI / 2 + (i / 6) * (Math.PI / 2);
    push(r0 - foot + Math.cos(a) * foot, foot + Math.sin(a) * foot, SURF.outer);
  }

  // the outer wall, densest near the foot and the rim (the highlights live there)
  const cx = r1 - 0.342 * bead;
  const cy = H - bead;
  const wallTop = cy - 0.94 * bead;
  const wallSteps = 22;
  for (let i = 1; i <= wallSteps; i++) {
    const t = i / wallSteps;
    const y = foot + (wallTop - foot) * (0.5 - 0.5 * Math.cos(Math.PI * t));
    push(outerRadius(y), y, SURF.outer);
  }

  // the bead: from its outer-lower side over the top to its inner-lower side
  const a0 = (-70 * Math.PI) / 180;
  const a1 = (250 * Math.PI) / 180;
  const beadSteps = 18;
  for (let i = 1; i < beadSteps; i++) {
    const a = a0 + ((a1 - a0) * i) / beadSteps;
    push(cx + Math.cos(a) * bead, cy + Math.sin(a) * bead, SURF.bead);
  }

  // the inner wall, down to the inner floor
  const innerTop = cy + Math.sin(a1) * bead;
  const { fillet, dome } = GLASS;
  for (let i = 0; i <= wallSteps; i++) {
    const t = i / wallSteps;
    const y = innerTop + (base + fillet - innerTop) * (0.5 - 0.5 * Math.cos(Math.PI * t));
    push(innerRadius(y), y, SURF.inner);
  }
  // the fillet into the floor
  const rf = innerRadius(base + fillet) - fillet;
  for (let i = 1; i <= 6; i++) {
    const a = (i / 6) * (Math.PI / 2);
    push(rf + Math.cos(a) * fillet, base + fillet - Math.sin(a) * fillet, SURF.inner);
  }
  // the inner floor: very slightly domed
  for (let i = 1; i <= 6; i++) {
    const r = rf * (1 - i / 6);
    push(r, base + dome * (1 - (r / rf) ** 2), SURF.floor);
  }
  return pts;
}

/**
 * A lathe of the profile with our own attributes: aSurf (surface kind) and
 * aAngle (radians around the axis, for the print and the condensation).
 * Normals come from the profile (smooth), facing out of the glass material.
 */
export function latheGeometry(pts: ProfilePoint[], segments: number): THREE.BufferGeometry {
  const rows = pts.length;
  const cols = segments + 1;
  const position = new Float32Array(rows * cols * 3);
  const normal = new Float32Array(rows * cols * 3);
  const surf = new Float32Array(rows * cols);
  const angle = new Float32Array(rows * cols);
  const uv = new Float32Array(rows * cols * 2);

  // profile normals from the neighbours' tangent: (ty, −tx) points out of the material
  const pn = pts.map((_, i) => {
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(rows - 1, i + 1)];
    const tx = b.r - a.r;
    const ty = b.y - a.y;
    const l = Math.hypot(tx, ty) || 1;
    return { nr: ty / l, ny: -tx / l };
  });

  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      const phi = (j / segments) * Math.PI * 2;
      const c = Math.cos(phi);
      const s = Math.sin(phi);
      const k = i * cols + j;
      position[k * 3] = pts[i].r * s;
      position[k * 3 + 1] = pts[i].y;
      position[k * 3 + 2] = pts[i].r * c;
      normal[k * 3] = pn[i].nr * s;
      normal[k * 3 + 1] = pn[i].ny;
      normal[k * 3 + 2] = pn[i].nr * c;
      surf[k] = pts[i].surf;
      angle[k] = phi;
      uv[k * 2] = j / segments;
      uv[k * 2 + 1] = pts[i].y / GLASS.height;
    }
  }

  const index: number[] = [];
  for (let i = 0; i < rows - 1; i++) {
    for (let j = 0; j < segments; j++) {
      const a = i * cols + j;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      index.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(position, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(normal, 3));
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  g.setAttribute("aSurf", new THREE.BufferAttribute(surf, 1));
  g.setAttribute("aAngle", new THREE.BufferAttribute(angle, 1));
  g.setIndex(index);
  fixWinding(g);
  g.computeBoundingSphere();
  return g;
}

/** make the triangles' winding agree with the normals (front faces = outward) */
function fixWinding(g: THREE.BufferGeometry) {
  const pos = g.getAttribute("position");
  const nrm = g.getAttribute("normal");
  const idx = g.getIndex();
  if (!idx) return;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const n = new THREE.Vector3();
  // a vote over a spread of triangles
  let agree = 0;
  for (let t = 0; t < idx.count; t += 3 * 97) {
    a.fromBufferAttribute(pos, idx.getX(t));
    b.fromBufferAttribute(pos, idx.getX(t + 1));
    c.fromBufferAttribute(pos, idx.getX(t + 2));
    b.sub(a);
    c.sub(a);
    b.cross(c);
    n.fromBufferAttribute(nrm, idx.getX(t));
    if (b.lengthSq() > 1e-14) agree += Math.sign(b.dot(n));
  }
  if (agree >= 0) return;
  const arr = idx.array as Uint16Array | Uint32Array;
  for (let t = 0; t < arr.length; t += 3) {
    const tmp = arr[t + 1];
    arr[t + 1] = arr[t + 2];
    arr[t + 2] = tmp;
  }
  idx.needsUpdate = true;
}
