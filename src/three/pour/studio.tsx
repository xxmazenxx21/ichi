import { useEffect, useMemo } from "react";
import * as THREE from "three";

import { GLASS } from "./glass-shape";
import { NOISE, OUTPUT, rawMaterial, SHARED_PARS, STUDIO } from "./glsl";
import { captureViewport, drive, REFRACT_LAYER, sharedUniforms, STUDIO_LAYER, studioMap } from "./shared";

// The seamless sweep: a floor that curves up into the back wall, mid gray
// where the light pools behind the glass, falling to near-black at the
// edges. A glossy floor: it reflects the rim cards and a soft image of the
// glass column, and carries the glass's shadow with a caustic inside it.
// Every gradient is dithered.

/** the cove: the floor starts curving up at z = COVE_Z with radius COVE_R; the wall stands at COVE_Z − COVE_R */
export const COVE_Z = -1.6;
export const COVE_R = 1.5;
export const WALL_Z = COVE_Z - COVE_R;

function sweepGeometry(): THREE.BufferGeometry {
  // the profile in (z, y), from the front of the floor to the top of the wall, with w = unrolled length
  const prof: { z: number; y: number; nz: number; ny: number; w: number }[] = [];
  const front = 16;
  for (let i = 0; i <= 8; i++) {
    const z = front + (COVE_Z - front) * (i / 8) ** 0.6;
    prof.push({ z, y: 0, nz: 0, ny: 1, w: COVE_Z - z });
  }
  for (let i = 1; i <= 24; i++) {
    const a = (i / 24) * (Math.PI / 2);
    prof.push({
      z: COVE_Z - Math.sin(a) * COVE_R,
      y: COVE_R - Math.cos(a) * COVE_R,
      nz: Math.sin(a),
      ny: Math.cos(a),
      w: a * COVE_R,
    });
  }
  const top = 14;
  for (let i = 1; i <= 6; i++) {
    const y = COVE_R + (top - COVE_R) * (i / 6) ** 1.4;
    prof.push({ z: WALL_Z, y, nz: 1, ny: 0, w: (Math.PI / 2) * COVE_R + (y - COVE_R) });
  }

  const xs = [-16, -6, -2, 0, 2, 6, 16];
  const rows = prof.length;
  const cols = xs.length;
  const position = new Float32Array(rows * cols * 3);
  const normal = new Float32Array(rows * cols * 3);
  const w = new Float32Array(rows * cols);
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      const k = i * cols + j;
      position.set([xs[j], prof[i].y, prof[i].z], k * 3);
      normal.set([0, prof[i].ny, prof[i].nz], k * 3);
      w[k] = prof[i].w;
    }
  }
  const index: number[] = [];
  for (let i = 0; i < rows - 1; i++) {
    for (let j = 0; j < cols - 1; j++) {
      const a = i * cols + j;
      // front faces toward +y / +z (the camera side)
      index.push(a, a + 1, a + cols, a + 1, a + cols + 1, a + cols);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(position, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(normal, 3));
  g.setAttribute("aW", new THREE.BufferAttribute(w, 1));
  g.setIndex(index);
  g.computeBoundingSphere();
  return g;
}

const vertexShader = /* glsl */ `
  in vec3 position;
  in vec3 normal;
  attribute float aW;
  varying vec3 vPos;
  varying vec3 vNrm;
  varying float vW;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vPos = world.xyz;
    vNrm = normal;
    vW = aW;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const fragmentShader = /* glsl */ `
  ${SHARED_PARS}
  uniform float uGlow;
  uniform vec4 uShadow;   // x: strength (clear glass ~0.3, milk ~0.85), y: caustic strength, z: turn, w: liquid top (y)
  uniform vec3 uCaustic;  // the caustic's colour (white, warm, amber)
  uniform vec3 uColumn;   // the liquid's colour, for the floor's reflection of the glass
  uniform float uS;
  varying vec3 vPos;
  varying vec3 vNrm;
  varying float vW;

  ${NOISE}
  ${STUDIO}
  ${OUTPUT}

  const float R0 = ${GLASS.r0.toFixed(4)};
  const float R1 = ${GLASS.r1.toFixed(4)};
  const float H = ${GLASS.height.toFixed(4)};

  // the floor's mirror image of the glass column: [colour, coverage]
  vec4 columnReflection(vec3 p, vec3 r) {
    // the glass as a cylinder of its lower radius (the image fades fast with height)
    float rc = R0 + 0.01;
    float a = dot(r.xz, r.xz);
    float b = 2.0 * dot(p.xz, r.xz);
    float c = dot(p.xz, p.xz) - rc * rc;
    float disc = b * b - 4.0 * a * c;
    if (disc <= 0.0 || a < 1e-5) return vec4(0.0);
    float t = (-b - sqrt(disc)) / (2.0 * a);
    if (t <= 0.0) return vec4(0.0);
    float yh = p.y + t * r.y;
    if (yh < 0.0 || yh > H) return vec4(0.0);
    // how far from the silhouette (edges soft), and the height fade
    float closest = abs(p.x * r.z - p.z * r.x) / sqrt(a);
    float core = smoothstep(rc, rc * 0.55, closest);
    float fade = exp(-yh * 2.6);
    vec3 col = vec3(0.0);
    float cover = 0.0;
    if (yh < uShadow.w) {
      col = uColumn;
      cover = 0.7 * core;
    }
    // the glass's own edges: two bright lines (the rim strips) at the silhouette
    float edge = smoothstep(0.55, 0.95, closest / rc) * (1.0 - smoothstep(0.96, 1.0, closest / rc));
    col += RIM_COLOR * edge * 0.35 * uLights.y;
    cover = max(cover, edge * 0.5);
    return vec4(col, cover * fade);
  }

  void main() {
    vec3 N = normalize(vNrm);
    vec3 V = normalize(cameraPosition - vPos);
    float floorness = smoothstep(0.6, 0.95, N.y);

    // the paper, pre-exposure (the stage exposes ×1.5)
    vec3 paper = WALL_LIN / 1.5;
    // the key's pool around the glass and the soft glow on the wall behind it
    float x = vPos.x;
    float wk = vW + 1.75;
    float pool = exp(-(x * x) / (2.0 * 1.9 * 1.9) - (wk * wk) / (2.0 * 1.55 * 1.55));
    float wg = vW - 2.15;
    float glow = exp(-(x * x) / (2.0 * 2.3 * 2.3) - (wg * wg) / (2.0 * 1.6 * 1.6));
    float lambert = 0.65 + 0.35 * max(dot(N, KEY_DIR), 0.0);
    // calibrated so the brightest wall is WALL_LIN (glsl.ts) after the stage's exposure
    float light = uLights.x * 0.62 * pool * lambert + uGlow * 0.58 * glow + 0.05 * uLights.w + 0.012;
    vec3 col = paper * light;

    // the floor: shadow, contact, caustic, then a lacquer reflection on top
    if (floorness > 0.0) {
      vec2 p = vPos.xz;
      float r = length(p);
      float occl = 0.0;
      // (round 6) the shadow, the contact and the caustic all live within 2 of the glass: the rest of
      // the floor skips them (a branch over large, coherent regions — the same pixels, less work)
      if (r < 2.0) {
        // the key throws the shadow back and to the right
        vec2 axis = normalize(-KEY_DIR.xz);
        vec2 side = vec2(-axis.y, axis.x);
        float along = dot(p, axis);
        float across = dot(p, side);
        float len = 1.75;
        float halfW = mix(R0, R1, clamp(along / len, 0.0, 1.0)) * 0.92 + along * 0.12;
        float pen = 0.05 + along * 0.22;
        float shadow = (1.0 - smoothstep(halfW - pen, halfW + pen, abs(across)))
          * smoothstep(-R0 * 0.6, R0 * 0.3, along)
          * (1.0 - smoothstep(len * 0.35, len, along));
        float contact = exp(-pow(max(r - R0, 0.0) / 0.045, 2.0)) * step(R0 * 0.9, r);
        occl = clamp(shadow * uShadow.x * uLights.x + contact * 0.55 * uLights.w, 0.0, 0.92);
        col *= 1.0 - occl * floorness;

        // the caustic: the glass is a lens, but the key is a big soft box — what it focuses into the
        // shadow is a soft pool of light shaped like the glass's own footprint drawn out along the
        // shadow, brightest just past the base and fading out with it. No hard rim, no focal line
        // (round 6: the crisp teardrop of a point light read as a spoon lying beside the glass)
        float pw = halfW * 0.58;
        float pool = exp(-(across * across) / (pw * pw))
          * smoothstep(R0 * 0.5, R0 * 1.7, along)
          * (1.0 - smoothstep(len * 0.14, len * 0.72, along));
        float caustic = pool * 0.34;
        // a moving network of light (the liquid's surface), only once there is a surface
        float net = 0.75 + 0.5 * gnoise(vec3(p * 9.0, uS * 0.05)) * uShadow.w;
        col += uCaustic * caustic * uShadow.y * uLights.x * net * floorness;
      }

      // lacquer: the rim strips, the top light, and the glass column
      vec3 R = reflect(-V, N);
      float F = fresnelSchlick(max(dot(N, V), 0.0), 0.03) * 0.7;
      vec3 env = studioEnv(R, 0.32);
      vec4 column = columnReflection(vPos, R);
      env = mix(env, column.rgb, column.a);
      col += env * F * floorness * (1.0 - occl * 0.7);
    }

    gl_FragColor = pourOut(col, 1.0);
  }
`;

/**
 * mid/high (round 6): the studio is a smooth, low-frequency picture, so it is drawn once a frame at the
 * refraction buffer's size into its own half-float target (refraction.tsx) — never at full size on screen,
 * never twice. `StudioImage` then lays that picture on the screen (upsampled, tone mapped and dithered
 * at full size: no bands) and into the refraction buffer (a copy). Low: no targets, drawn directly.
 */
export function Studio({ buffered }: { buffered: boolean }) {
  const studio = useMemo(() => {
    const geometry = sweepGeometry();
    const uniforms = sharedUniforms({
      uGlow: drive.uGlow,
      uShadow: drive.uShadow,
      uCaustic: drive.uCaustic,
      uColumn: drive.uColumn,
      uS: drive.uS,
    });
    const material = rawMaterial({ vertexShader, fragmentShader, uniforms });
    material.name = "pour-studio";
    return { geometry, material };
  }, []);
  useEffect(
    () => () => {
      studio.geometry.dispose();
      studio.material.dispose();
    },
    [studio],
  );
  return (
    <mesh
      geometry={studio.geometry}
      material={studio.material}
      frustumCulled={false}
      renderOrder={-10}
      // buffered: only its own target's pass sees it (STUDIO_LAYER); low: the screen draws it
      onUpdate={(m) => m.layers.set(buffered ? STUDIO_LAYER : 0)}
      onBeforeRender={captureViewport}
    />
  );
}

const imageVertex = /* glsl */ `
  in vec3 position;
  void main() {
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const imageFragment = /* glsl */ `
  ${SHARED_PARS}
  uniform sampler2D uStudio;
  ${OUTPUT}
  void main() {
    // on screen: where this pixel is in the View; in the refraction buffer: the same size, pixel for pixel
    vec2 uv = uScreen > 0.5 ? (gl_FragCoord.xy - uViewport.xy) / uViewport.zw : gl_FragCoord.xy / vec2(textureSize(uStudio, 0));
    gl_FragColor = pourOut(textureLod(uStudio, uv, 0.0).rgb, 1.0);
  }
`;

/** one triangle over the whole View (shared by every mount, never disposed) */
const cover = new THREE.BufferGeometry();
cover.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));

/** mid/high: the studio's picture (drawn by refraction.tsx's first pass), on screen and in the buffer */
export function StudioImage() {
  const material = useMemo(() => {
    const m = rawMaterial({
      vertexShader: imageVertex,
      fragmentShader: imageFragment,
      uniforms: sharedUniforms({ uStudio: studioMap }),
      // behind everything (the studio never hid anything); depth-tested, so the dive's lens mask holds
      depthWrite: false,
    });
    m.name = "pour-studio-image";
    return m;
  }, []);
  useEffect(() => () => material.dispose(), [material]);
  return (
    <mesh
      geometry={cover}
      material={material}
      frustumCulled={false}
      renderOrder={-10}
      onUpdate={(m) => m.layers.enable(REFRACT_LAYER)}
      onBeforeRender={captureViewport}
    />
  );
}
