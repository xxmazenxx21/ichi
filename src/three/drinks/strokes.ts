import * as THREE from "three";

import { strokePoint, type Stroke } from "@/lib/kanji";

// A kanji stroke in 3D: a ribbon that is written in, then bends to where it belongs. Every vertex knows
// two places (flat, as written, and its target on or in the cup); the shader moves it from one to the other.

export type StrokeUniforms = {
  /** 0 → 1: the brush writes it */
  uDraw: THREE.IUniform<number>;
  /** 0 → 1: it slides into place */
  uJoin: THREE.IUniform<number>;
  /** how much later the far end arrives (it winds onto the paper cup; into the clear cup it slides whole) */
  uLag: THREE.IUniform<number>;
  /** 1 = over the rim first and then down, so it never crosses the wall of a clear cup; 0 = straight there */
  uOver: THREE.IUniform<number>;
  uOpacity: THREE.IUniform<number>;
  uFrom: THREE.IUniform<THREE.Color>;
  uTo: THREE.IUniform<THREE.Color>;
  uSeed: THREE.IUniform<number>;
};

/** the paper cup's sleeve: z0, r0, z1, r1 (scripts/cups/geometry.py) */
const SLEEVE = { z0: 1.15, r0: 3.24, z1: 11.64, r1: 4.2 };

const vertexShader = /* glsl */ `
  attribute vec3 target;
  uniform float uJoin; uniform float uLag; uniform float uOver;
  varying vec2 vUv; varying float vJoined;
  void main() {
    vUv = uv;
    float t = clamp(uJoin * (1.0 + uLag) - uv.x * uLag, 0.0, 1.0);
    t = t * t * (3.0 - 2.0 * t);
    vJoined = t;
    float across = mix(t, smoothstep(0.0, 0.5, t), uOver);
    float down = mix(t, t * t, uOver);
    vec3 at = vec3(mix(position.x, target.x, across), mix(position.y, target.y, down), mix(position.z, target.z, across));
    // around a paper cup, never through it
    float wall = ${SLEEVE.r0.toFixed(2)} + ${((SLEEVE.r1 - SLEEVE.r0) / (SLEEVE.z1 - SLEEVE.z0)).toFixed(4)} * (clamp(at.y, 0.0, 12.0) - ${SLEEVE.z0.toFixed(2)}) + 0.05;
    float r = max(length(at.xz), 0.001);
    at.xz *= mix(max(1.0, wall / r), 1.0, uOver);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(at, 1.0);
  }
`;
const fragmentShader = /* glsl */ `
  uniform float uDraw; uniform float uOpacity; uniform float uSeed; uniform vec3 uFrom; uniform vec3 uTo;
  varying vec2 vUv; varying float vJoined;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float grain(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  void main() {
    // the hairs of the brush: each one is a little ahead or behind, and runs dry near the end
    float hair = grain(vec2(uSeed, vUv.y * 20.0));
    float front = uDraw * 1.1 - 0.1 * hair;
    float written = 1.0 - smoothstep(front - 0.006, front + 0.002, vUv.x);
    float dry = smoothstep(0.5, 0.95, vUv.x) * smoothstep(0.52, 0.86, grain(vec2(vUv.x * 7.0 + uSeed, vUv.y * 24.0)));
    float edge = abs(vUv.y * 2.0 - 1.0);
    float rough = 1.0 - smoothstep(0.9, 1.0, edge + 0.12 * grain(vec2(vUv.x * 46.0, uSeed + sign(vUv.y - 0.5))));
    float alpha = written * mix(rough * (1.0 - 0.85 * dry), 1.0, vJoined) * uOpacity;
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(mix(uFrom, uTo, vJoined), alpha);
    #include <colorspace_fragment>
  }
`;

type Options = {
  stroke: Stroke;
  /** the character's square in the scene: its middle and its side, cm */
  center: THREE.Vector3;
  size: number;
  target: (u: number, v: number, out: THREE.Vector3) => THREE.Vector3;
  color: THREE.ColorRepresentation;
  lag: number;
  over: boolean;
  seed: number;
};

export function buildStroke({ stroke, center, size, target, color, lag, over, seed }: Options) {
  const COLUMNS = 72;
  const ROWS = 8;
  const flat: number[] = [];
  const goal: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const p = new THREE.Vector3();
  for (let i = 0; i <= COLUMNS; i++) {
    for (let j = 0; j <= ROWS; j++) {
      const u = i / COLUMNS;
      const v = j / ROWS;
      const [x, y] = strokePoint(stroke, u, v * 2 - 1);
      flat.push(center.x + (x - 0.5) * size, center.y - (y - 0.5) * size, center.z);
      target(u, v, p);
      goal.push(p.x, p.y, p.z);
      uv.push(u, v);
      if (i < COLUMNS && j < ROWS) {
        const a = i * (ROWS + 1) + j;
        const b = a + ROWS + 1;
        index.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(flat, 3));
  geometry.setAttribute("target", new THREE.Float32BufferAttribute(goal, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  const uniforms: StrokeUniforms = {
    uDraw: { value: 0 },
    uJoin: { value: 0 },
    uLag: { value: lag },
    uOver: { value: over ? 1 : 0 },
    uOpacity: { value: 1 },
    uFrom: { value: new THREE.Color("#ffffff") },
    uTo: { value: new THREE.Color(color) },
    uSeed: { value: seed },
  };
  const material = new THREE.ShaderMaterial({
    name: "drinks-stroke",
    vertexShader,
    fragmentShader,
    uniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const mesh = new THREE.Mesh(geometry, material);
  // the shader moves the vertices: the sphere three culls by would be wrong
  mesh.frustumCulled = false;
  return { mesh, uniforms };
}

/**
 * Where the wave runs on the paper cup's front: its two edges as (degrees around the cup from the logo,
 * height up the sleeve 0..1), bottom to top. The same numbers draw the print: WAVE in scripts/cups/print.py.
 */
const WAVE_EDGES = [
  [[-28, -0.06], [-11, 0.02], [8, 0.104], [32, 0.19], [56, 0.2875], [74, 0.402], [85, 0.62], [92, 0.86], [98, 1.1]],
  [[56, -0.07], [51.6, 0.017], [48.6, 0.1], [56, 0.215], [67, 0.278], [79, 0.34], [89, 0.5], [99, 0.655], [113, 0.75], [125, 0.844], [128.4, 0.9], [125, 0.985], [120, 1.1]],
] as const;

function edgeCurve(points: readonly (readonly [number, number])[]) {
  return new THREE.CatmullRomCurve3(points.map(([angle, t]) => new THREE.Vector3(angle / 60, t, 0)));
}

/** the wave as a ribbon target: u along it, v across it, just off the paper */
export function waveTarget() {
  const [left, right] = WAVE_EDGES.map(edgeCurve);
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  return (u: number, v: number, out: THREE.Vector3) => {
    left.getPointAt(u, a);
    right.getPointAt(u, b);
    a.lerp(b, v);
    const t = Math.min(0.995, Math.max(0.004, a.y));
    const angle = (a.x * 60 * Math.PI) / 180;
    const r = SLEEVE.r0 + (SLEEVE.r1 - SLEEVE.r0) * t + 0.05;
    return out.set(r * Math.sin(angle), SLEEVE.z0 + (SLEEVE.z1 - SLEEVE.z0) * t, r * Math.cos(angle));
  };
}

/** a slab across the inside of the clear cup at a height, where a layer opens from */
export function slabTarget(at: number) {
  const r = 3.17 + 0.084 * at - 0.35;
  return (u: number, v: number, out: THREE.Vector3) => out.set((2 * u - 1) * r, at + (0.5 - v) * 0.5, 0);
}
