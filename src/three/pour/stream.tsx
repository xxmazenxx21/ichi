import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";

import { pourView } from "@/lib/pour-plan";

import { streamFrames, streamTop } from "./drink";
import { innerRadius } from "./glass-shape";
import { MILK, NOISE, OUTPUT, rawMaterial, SHARED_PARS, STUDIO } from "./glsl";
import { easeOut, hash01, inOut, levelAt, smooth, span, STREAM_G, STREAM_SRC, STREAM_V0, STREAMS } from "./motion";
import { drive, REFRACT_LAYER, sharedUniforms } from "./shared";

// A poured stream and the splash where it lands. The stream is a tube whose
// every ring is a parcel that left the (unseen) source at its own time: its
// radius comes from the flow at that time, so the head falls down the stream
// and the tail thins away by itself; necks travel down it, it narrows as it
// speeds up, and it sways a little, pinned where it lands. The splash is a
// crown — a thin sheet rising in points around the impact, flinging a ring of
// droplets — that sinks into a small steady collar while the stream runs.
// Everything is a function of s (pourView.s).

type Kind = keyof typeof STREAMS;

const RINGS = 150;
const SIDES = 14;
const CROWN_AROUND = 60;
const CROWN_UP = 7;
const CROWN_DROPS = 12;
const SPIKES = 12;

function tubeGeometry(): THREE.BufferGeometry {
  const ta: number[] = [];
  const index: number[] = [];
  for (let j = 0; j <= RINGS; j++) {
    for (let i = 0; i <= SIDES; i++) ta.push(j / RINGS, i / SIDES);
  }
  const w = SIDES + 1;
  for (let j = 0; j < RINGS; j++) {
    for (let i = 0; i < SIDES; i++) {
      const a = j * w + i;
      // rings run downward (t), angle counter-clockwise from above: outward faces
      index.push(a, a + w, a + 1, a + 1, a + w, a + w + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(ta.length * 1.5), 3));
  g.setAttribute("aTA", new THREE.Float32BufferAttribute(ta, 2));
  g.setIndex(index);
  return g;
}

function crownGeometry(): THREE.BufferGeometry {
  const uv: number[] = [];
  const index: number[] = [];
  for (let j = 0; j <= CROWN_UP; j++) {
    for (let i = 0; i <= CROWN_AROUND; i++) uv.push(i / CROWN_AROUND, j / CROWN_UP);
  }
  const w = CROWN_AROUND + 1;
  for (let j = 0; j < CROWN_UP; j++) {
    for (let i = 0; i < CROWN_AROUND; i++) {
      const a = j * w + i;
      index.push(a, a + 1, a + w, a + 1, a + w + 1, a + w);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(uv.length * 1.5), 3));
  g.setAttribute("aUV", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  return g;
}

const STREAM_GLSL = /* glsl */ `
  uniform vec4 uStream;   // x, z (glass-local), the landing height, radius at the drink's height
  uniform vec4 uFlow;     // release, stop, ramp in, ramp out (svh)
  uniform float uTop;     // where the line leaves the top of the screen: the tube starts there (the rest is unseen)
  uniform float uS;
  const float SRC = ${STREAM_SRC.toFixed(3)};
  const float V0 = ${STREAM_V0.toFixed(4)};
  const float G = ${STREAM_G.toFixed(4)};

  float fallT(float y) {
    float h = max(SRC - y, 0.0);
    return (-V0 + sqrt(V0 * V0 + 2.0 * G * h)) / G;
  }
  float flowAt(float te) {
    return smoothstep(uFlow.x, uFlow.x + uFlow.z, te) * (1.0 - smoothstep(uFlow.y - uFlow.w, uFlow.y, te));
  }
  // a falling stream narrows as it speeds up (r ∝ v^-½); necks travel down it
  float radiusAt(float y) {
    float k = 2.0 * G / (V0 * V0);
    float base = uStream.w * pow((1.0 + k * max(SRC - y, 0.0)) / (1.0 + k * (SRC - 0.75)), -0.25);
    float neck = 1.0 + 0.07 * sin((y + uS * 0.42) * 44.0) + 0.06 * gnoise(vec3(0.0, (y + uS * 0.4) * 7.0, 3.0));
    return base * sqrt(flowAt(uS - fallT(y))) * neck;
  }
  // a slow sway, pinned where it lands
  vec2 swayAt(float y) {
    float amp = 0.007 * clamp((SRC - y) / 1.6, 0.0, 1.0) * smoothstep(uStream.z, uStream.z + 0.14, y);
    float ph = y * 2.1 + uS * 0.22;
    return vec2(gnoise(vec3(ph, 1.3, 0.0)), gnoise(vec3(ph, 7.7, 0.0))) * amp;
  }
`;

// One vertex shader for the three parts (uPart: 0 the tube, 1 the crown, 2 the droplets) and one
// fragment shader for both kinds (uKind: 0 milk, 1 espresso): a single program for every stream piece.
const vertexShader = /* glsl */ `
  in vec3 position;
  in vec3 normal;
  in mat4 instanceMatrix;
  in vec2 aTA;
  in vec2 aUV;
  uniform int uPart;
  uniform vec4 uCrown;     // base radius, height, flare, seed
  uniform vec3 uCrownPos;  // where the stream lands (glass-local)
  uniform vec3 uCrownUp;   // the surface's normal there
  uniform highp sampler3D uNoise;
  varying vec3 vPos;
  varying vec3 vNrm;
  varying float vRad;
  varying vec2 vFlowUv;
  ${NOISE}
  ${STREAM_GLSL}

  vec3 crownPoint(float u, float v, vec3 t1, vec3 t2) {
    float a = u * 6.28318531;
    vec2 d = vec2(cos(a), sin(a));
    // points rising around the rim, uneven
    float spikes = pow(0.5 + 0.5 * cos(${SPIKES}.0 * a + 0.8 * sin(3.0 * a + uCrown.w)), 3.0);
    float h = uCrown.y * (0.55 + 0.45 * spikes) * (0.85 + 0.3 * gnoise(vec3(d * 2.0, uCrown.w)));
    float r = uCrown.x + uCrown.z * v * v + 0.003 * spikes * v;
    return uCrownPos + (t1 * d.x + t2 * d.y) * r + uCrownUp * (h * v);
  }

  void main() {
    vec3 p;
    vec3 n;
    if (uPart == 0) {
      // the tube: denser rings toward the landing point
      float t = 1.0 - pow(1.0 - aTA.x, 1.6);
      float y = mix(min(SRC, uTop), uStream.z, t);
      float a = aTA.y * 6.28318531;
      vec2 dir = vec2(sin(a), cos(a));
      float r = radiusAt(y);
      float dr = (radiusAt(y + 0.004) - radiusAt(y - 0.004)) / 0.008;
      vec2 c = uStream.xy + swayAt(y);
      p = vec3(c.x + dir.x * r, y, c.y + dir.y * r);
      n = normalize(vec3(dir.x, -dr, dir.y));
      vRad = r;
      vFlowUv = vec2(aTA.y, y + uS * 0.42);
    } else if (uPart == 1) {
      // the crown
      vec3 up = uCrownUp;
      vec3 t1 = normalize(abs(up.z) < 0.9 ? cross(up, vec3(0.0, 0.0, 1.0)) : cross(up, vec3(1.0, 0.0, 0.0)));
      vec3 t2 = cross(up, t1);
      p = crownPoint(aUV.x, aUV.y, t1, t2);
      vec3 pu = crownPoint(aUV.x + 0.004, aUV.y, t1, t2);
      vec3 pv = crownPoint(aUV.x, aUV.y + 0.02, t1, t2);
      n = normalize(cross(pu - p, pv - p));
      vRad = 0.004;
      vFlowUv = aUV;
    } else {
      // a droplet
      p = (instanceMatrix * vec4(position, 1.0)).xyz;
      n = mat3(instanceMatrix) * normal;
      vRad = 0.003;
      vFlowUv = vec2(0.0);
    }
    vec4 world = modelMatrix * vec4(p, 1.0);
    vPos = world.xyz;
    vNrm = normalize(mat3(modelMatrix) * n);
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const fragmentShader = /* glsl */ `
  ${SHARED_PARS}
  uniform float uS;
  uniform int uKind;
  varying vec3 vPos;
  varying vec3 vNrm;
  varying float vRad;
  varying vec2 vFlowUv;
  ${NOISE}
  ${STUDIO}
  ${MILK}
  ${OUTPUT}

  void main() {
    vec3 N = normalize(vNrm) * (gl_FrontFacing ? 1.0 : -1.0);
    vec3 V = normalize(cameraPosition - vPos);
    float NdV = clamp(dot(N, V), 0.0, 1.0);
    float F = fresnelSchlick(NdV, 0.02);
    vec3 R = reflect(-V, N);
    // the surface flows: its reflections stretch and ripple down the stream
    float streak = 0.75 + 0.5 * gnoise(vec3(vFlowUv.x * 9.0, vFlowUv.y * 26.0, 0.5));
    vec3 spec = studioEnv(R, 0.04) * streak;
    // the key's highlight: one crisp line down the stream (a liquid, not a painted ribbon), carried by the flow
    vec3 H = normalize(KEY_DIR + V);
    float glint = pow(max(dot(N, H), 0.0), 140.0) * (0.55 + 0.45 * streak) * uLights.x;
    vec3 col;
    if (uKind == 1) {
    // espresso: dark and translucent — what is behind comes through amber (blue absorbed first),
    // the key glows in it where it is thin, and its gloss is tinted gold by the crema
    float thick = 2.0 * vRad * max(NdV, 0.12);
    vec3 trans = exp(-vec3(55.0, 95.0, 170.0) * thick * 7.0);
    vec3 behind = studioEnv(refract(-V, N, 0.75), 0.25) + vec3(0.9, 0.85, 0.8) * 0.35 * uLights.x;
    float key = max(dot(N, KEY_DIR) * 0.5 + 0.5, 0.0);
    vec3 body = behind * trans + vec3(0.06, 0.025, 0.008) * key * uLights.x;
    col = body * (1.0 - F) + spec * F * vec3(1.0, 0.86, 0.62) * 1.3 + vec3(1.0, 0.86, 0.62) * glint * 0.9;
    } else {
    // thin where seen edge-on and where the stream is narrow: the rims shine through
    float thin = pow(1.0 - NdV, 2.0) * 0.8 + (1.0 - smoothstep(0.004, 0.014, vRad)) * 0.4;
    vec3 body = milkLight(N, V, thin);
    // (milk is bright: the line reads by the shade the satin body falls into beside it)
    col = body * (1.0 - F) * (1.0 - 0.12 * smoothstep(0.2, 0.9, NdV) * (1.0 - glint)) + spec * F + KEY_COLOR * glint * 0.7;
    }
    gl_FragColor = pourOut(col, 1.0);
  }
`;

// ---------------------------------------------------------------- the splash, in s

type CrownState = { r: number; h: number; flare: number; show: boolean };
const crown: CrownState = { r: 0, h: 0, flare: 0, show: false };

/** the crown rises in ~2 svh, sinks by ~9, and leaves a small collar while the stream runs (k: size) */
function crownAt(age: number, after: number, s: number, k: number, out: CrownState): CrownState {
  if (age < 0) {
    out.show = false;
    return out;
  }
  const rise = easeOut(span(age, 0, 2.2));
  const sink = inOut(span(age, 2.2, 9), 2);
  const collar = smooth(span(age, 3, 9)) * (after < 0 ? 1 : 1 - smooth(span(after, 0, 3)));
  const crownH = 0.05 * rise * (1 - sink);
  const collarH = (0.0065 + 0.0015 * Math.sin(s * 1.1)) * collar;
  out.h = Math.max(crownH, collarH) * k;
  out.r = (0.011 + 0.027 * easeOut(span(age, 0, 5)) * (1 - 0.45 * collar * sink)) * k;
  out.flare = 0.016 * rise * (1 - 0.7 * sink) * k;
  out.show = out.h > 0.0006;
  return out;
}

const up = new THREE.Vector3();
const t1 = new THREE.Vector3();
const t2 = new THREE.Vector3();
const drop = new THREE.Vector3();
const dropQ = new THREE.Quaternion();
const dropScale = new THREE.Vector3();
const dropMatrix = new THREE.Matrix4();
const Z = new THREE.Vector3(0, 0, 1);
const X = new THREE.Vector3(1, 0, 0);

/** droplet k flung off a crown point: where it is at age, and its radius (0: gone) */
function crownDrop(k: number, age: number, impact: THREE.Vector3, size: number, out: THREE.Vector3): number {
  const h1 = hash01(k * 3.1 + 0.7);
  const h2 = hash01(k * 5.3 + 1.9);
  const born = 1.4 + 0.6 * h1;
  const t = age - born;
  if (t < 0) return 0;
  const a = ((k + 0.5 + 0.35 * (h2 - 0.5)) / CROWN_DROPS) * Math.PI * 2;
  const ca = Math.cos(a);
  const sa = Math.sin(a);
  // leaves a crown point, outward and up, then falls
  const rr = (0.03 + 0.012 * h2) * size;
  const hh = (0.04 + 0.012 * h1) * size;
  const vOut = (0.016 + 0.012 * h2) * size;
  const vUp = (0.022 + 0.016 * h1) * Math.sqrt(size);
  out
    .copy(impact)
    .addScaledVector(t1, ca * (rr + vOut * t))
    .addScaledVector(t2, sa * (rr + vOut * t))
    .addScaledVector(up, hh + vUp * t);
  out.y -= 0.5 * 0.045 * t * t;
  const r = (0.0032 + 0.0026 * h1) * size * (1 - span(t, 4, 6.5));
  // gone into the drink, or it would touch the glass
  if (out.y < impact.y - 0.03 || Math.hypot(out.x, out.z) > innerRadius(out.y) - 0.012) return 0;
  return r;
}

const impactPos = new THREE.Vector3();

export function Stream({ kind }: { kind: Kind }) {
  const tubeRef = useRef<THREE.Mesh>(null);
  const crownRef = useRef<THREE.Mesh>(null);
  const dropsRef = useRef<THREE.InstancedMesh>(null);
  const spec = STREAMS[kind];

  const parts = useMemo(() => {
    const own = {
      uStream: { value: new THREE.Vector4(spec.xz[0], spec.xz[1], 0, spec.radius) },
      uFlow: { value: new THREE.Vector4(spec.release, spec.stop, spec.rampIn, spec.rampOut) },
      uTop: streamTop[kind],
      uCrown: { value: new THREE.Vector4(0, 0, 0, kind === "milk" ? 1.7 : 4.2) },
      uCrownPos: { value: new THREE.Vector3() },
      uCrownUp: { value: new THREE.Vector3(0, 1, 0) },
      uS: drive.uS,
    };
    const material = (part: number, side: THREE.Side) => {
      const m = rawMaterial({
        vertexShader,
        fragmentShader,
        uniforms: sharedUniforms({ ...own, uPart: { value: part }, uKind: { value: kind === "espresso" ? 1 : 0 } }),
        side,
      });
      m.name = `pour-stream-${kind}-${part}`;
      return m;
    };
    return {
      own,
      tube: tubeGeometry(),
      crownGeometry: crownGeometry(),
      dropGeometry: new THREE.SphereGeometry(1, 12, 8),
      tubeMaterial: material(0, THREE.FrontSide),
      crownMaterial: material(1, THREE.DoubleSide),
      dropMaterial: material(2, THREE.FrontSide),
    };
  }, [kind, spec]);

  useEffect(
    () => () => {
      parts.tube.dispose();
      parts.crownGeometry.dispose();
      parts.dropGeometry.dispose();
      parts.tubeMaterial.dispose();
      parts.crownMaterial.dispose();
      parts.dropMaterial.dispose();
    },
    [parts],
  );

  useFrame(() => {
    const tube = tubeRef.current;
    const crownMesh = crownRef.current;
    const drops = dropsRef.current;
    if (!tube || !crownMesh || !drops) return;
    const s = pourView.s;
    const frame = streamFrames[kind];
    // in the air: from the release until the tail has landed (a little margin for the thin tail)
    const pouring = pourView.onScreen && s > spec.release - 0.5 && (frame.after < 0 || frame.after < 1);
    tube.visible = pouring;
    const { own } = parts;
    own.uStream.value.setZ(frame.impact.y);

    const size = kind === "espresso" ? 0.55 : 1;
    crownAt(frame.age, frame.after, s, size, crown);
    crownMesh.visible = pourView.onScreen && crown.show;
    impactPos.set(spec.xz[0], frame.impact.y, spec.xz[1]);
    up.set(frame.impact.nx, frame.impact.ny, frame.impact.nz);
    if (up.y < 0.3) up.set(0, 1, 0);
    up.normalize();
    t1.crossVectors(up, Math.abs(up.z) < 0.9 ? Z : X).normalize();
    t2.crossVectors(up, t1);
    own.uCrown.value.set(crown.r, crown.h, crown.flare, own.uCrown.value.w);
    own.uCrownPos.value.copy(impactPos);
    own.uCrownUp.value.copy(up);

    let any = false;
    const level = levelAt(s);
    for (let k = 0; k < CROWN_DROPS; k++) {
      const r = frame.age < 0 ? 0 : crownDrop(k, frame.age, impactPos, size, drop);
      const alive = r > 0 && drop.y > level - 0.004;
      any ||= alive;
      dropMatrix.compose(drop, dropQ, dropScale.setScalar(alive ? r : 0));
      drops.setMatrixAt(k, dropMatrix);
    }
    drops.instanceMatrix.needsUpdate = true;
    drops.visible = pourView.onScreen && any;
  }, -1);

  return (
    <>
      <mesh
        ref={tubeRef}
        geometry={parts.tube}
        material={parts.tubeMaterial}
        frustumCulled={false}
        renderOrder={12}
        onUpdate={(m) => m.layers.enable(REFRACT_LAYER)}
      />
      <mesh
        ref={crownRef}
        geometry={parts.crownGeometry}
        material={parts.crownMaterial}
        frustumCulled={false}
        renderOrder={13}
        onUpdate={(m) => m.layers.enable(REFRACT_LAYER)}
      />
      <instancedMesh
        ref={dropsRef}
        args={[parts.dropGeometry, parts.dropMaterial, CROWN_DROPS]}
        frustumCulled={false}
        renderOrder={13}
      />
    </>
  );
}
