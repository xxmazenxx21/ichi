import * as THREE from "three";

import { take } from "@/lib/preload";

import { mapUrl } from "../files";

// Condensation on the two iced cups. The small drops are a picture (scripts/cups/textures.py: their height, over
// the front half of the cup, none on the print). Now and then one lets go: it slides down slowly, stops, goes
// on, a little to the side, and leaves a wet trail that fades. All of it is drawn by the plastic's own shader
// (materials.ts), in the cup's own space, so the drops are part of the cup when it turns or tilts.

/** how many can slide at once on a cup; the shader's arrays are this long */
export const RUNS = 2;
/** cm: what the picture covers, from the table up */
const TOP = 12.7;

type Run = { on: boolean; y: number; end: number; speed: number; pause: number; next: number; trail: number };

export type DewUniforms = {
  uDrops: THREE.IUniform<THREE.Texture>;
  /** 0 → 1: the cold drink is in, the cup sweats */
  uDew: THREE.IUniform<number>;
  /** the other cup wears the picture mirrored */
  uFlip: THREE.IUniform<number>;
  /** a sliding drop: angle on the cup (radians from the logo), height, radius (cm), how much of it is there */
  uRun: THREE.IUniform<THREE.Vector4[]>;
  /** its trail: where it began (cm), the seed of its path, how wet it still is */
  uTrail: THREE.IUniform<THREE.Vector3[]>;
};

/** the picture of the drops, one for both cups */
export async function loadDrops(lite: boolean): Promise<THREE.Texture> {
  const image = await createImageBitmap(await take(mapUrl("cup-dew")), {
    colorSpaceConversion: "none",
    ...(lite ? { resizeWidth: 512, resizeHeight: 512, resizeQuality: "high" } : null),
  });
  const texture = new THREE.Texture(image);
  texture.flipY = false;
  texture.wrapS = THREE.MirroredRepeatWrapping;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

const between = (a: number, b: number) => a + Math.random() * (b - a);

export function createDew(drops: THREE.Texture, flip: boolean, most: number) {
  const uniforms: DewUniforms = {
    uDrops: { value: drops },
    uDew: { value: 0 },
    uFlip: { value: flip ? -1 : 1 },
    uRun: { value: Array.from({ length: RUNS }, () => new THREE.Vector4(0, 0, 0.1, 0)) },
    uTrail: { value: Array.from({ length: RUNS }, () => new THREE.Vector3()) },
  };
  const runs: Run[] = Array.from({ length: RUNS }, () => ({ on: false, y: 0, end: 0, speed: 0, pause: 0, next: 0, trail: 0 }));
  /** seconds to the next one; the two cups do not start together */
  let wait = flip ? 3.4 : 1.2;

  const start = (i: number) => {
    const run = runs[i];
    // beside the print, or under it: never across it
    const side = Math.random() < 0.72;
    const angle = side ? between(0.9, 1.1) * (Math.random() < 0.5 ? -1 : 1) : between(-0.62, 0.62);
    run.y = side ? between(6.2, 10) : between(3.9, 4.3);
    run.end = side ? between(0.9, 2.6) : between(0.8, 1.3);
    Object.assign(run, { on: true, speed: 0, pause: 0.5, next: run.y, trail: 1 });
    uniforms.uRun.value[i].set(angle, run.y, between(0.12, 0.155), 0);
    uniforms.uTrail.value[i].set(run.y, Math.random() * 6.28, 1);
  };

  return {
    uniforms,
    /** @param sliding only once the cups have settled. The page's loop sleeps off screen, and so do the drops */
    step: (delta: number, sliding: boolean) => {
      const dt = Math.min(delta, 0.05);
      if (sliding) wait -= dt;
      runs.forEach((run, i) => {
        const drop = uniforms.uRun.value[i];
        const trail = uniforms.uTrail.value[i];
        if (run.on) {
          // it swells first, then slides from stop to stop
          drop.w = Math.min(1, drop.w + dt / 0.9);
          if (run.pause > 0) run.pause -= dt;
          else if (run.y <= run.next) {
            run.next = run.y - between(0.7, 2.4);
            run.pause = Math.random() < 0.7 ? between(0.25, 1.1) : 0;
          }
          const goal = run.pause > 0 ? 0.02 : between(0.55, 1.15);
          run.speed += (goal - run.speed) * Math.min(1, dt * (goal < run.speed ? 5 : 1.8));
          run.y -= run.speed * dt * (drop.w > 0.98 ? 1 : 0);
          drop.y = run.y;
          if (run.y < run.end) run.on = false;
        } else if (trail.z > 0) {
          // it has run out; what it left dries, and the small drops come back
          drop.w = Math.max(0, drop.w - dt / 1.2);
          run.trail = Math.max(0, run.trail - dt / 3.5);
          trail.z = run.trail;
        }
      });
      if (wait > 0) return;
      const free = runs.findIndex((run, i) => i < most && !run.on && uniforms.uTrail.value[i].z === 0);
      if (free >= 0) start(free);
      wait = between(3, 6.5);
    },
  };
}

/**
 * For the plastic's fragment shader: the drops at a point of the cup's outer wall. Returns the slope of the
 * water there (to the right, up) and, in z, how much of it is water.
 */
export const DEW = /* glsl */ `
  uniform sampler2D uDrops; uniform float uDew; uniform float uFlip;
  uniform vec4 uRun[${RUNS}]; uniform vec3 uTrail[${RUNS}];
  float dropHeight(vec2 at) { float h = texture2D(uDrops, at).r; return h * h; }
  vec3 dewAt(vec3 p) {
    float angle = atan(p.x, p.z);
    vec2 at = vec2(0.5 + uFlip * angle / 3.14159, 1.0 - p.y / ${TOP.toFixed(1)});
    float e = 1.0 / 1024.0;
    float h = dropHeight(at);
    vec2 slope = vec2(dropHeight(at - vec2(e * uFlip, 0.0)) - dropHeight(at + vec2(e * uFlip, 0.0)), dropHeight(at + vec2(0.0, e)) - dropHeight(at - vec2(0.0, e))) * 6.5;
    float water = smoothstep(0.012, 0.05, h) * smoothstep(1.0 - uDew, 1.25 - uDew, 0.25 + 3.0 * h);
    float reach = length(p.xz);
    for (int i = 0; i < ${RUNS}; i++) {
      vec4 run = uRun[i];
      vec3 trail = uTrail[i];
      if (trail.z <= 0.0) continue;
      // the way it takes, drifting a little: the same at every height, so the trail stays where the drop was
      float way = run.x + 0.030 * (sin(p.y * 1.5 + trail.y) - sin(trail.x * 1.5 + trail.y)) + 0.012 * sin(p.y * 4.3 + trail.y * 2.0);
      float across = (angle - way) * reach;
      float above = p.y - run.y;
      // the trail: wiped clean, a thin wet film with soft edges, drying from the top
      float wet = trail.z * step(0.0, above) * (1.0 - smoothstep(trail.x - 0.3, trail.x, p.y)) * exp(-above * 0.26);
      float wide = run.z * 0.7;
      float film = wet * (1.0 - smoothstep(wide * 0.7, wide, abs(across)));
      water *= 1.0 - min(1.0, 1.4 * trail.z) * step(0.0, above) * (1.0 - smoothstep(trail.x - 0.3, trail.x, p.y)) * (1.0 - smoothstep(run.z * 0.8, run.z * 1.3, abs(across)));
      slope = mix(slope, vec2(across / wide * 0.95, 0.0), film);
      water = max(water, film * 0.7);
      // the drop itself, round below and drawn out above
      vec2 d = vec2(across, above) / (run.z * run.w * vec2(1.0, above > 0.0 ? 2.1 : 1.15) + 1e-4);
      d.x *= 1.0 + 0.7 * max(0.0, d.y);
      float body = 1.0 - smoothstep(0.86, 1.0, length(d));
      slope = mix(slope, d * 1.15, body);
      water = max(water, body);
    }
    return vec3(slope, water);
  }
`;
