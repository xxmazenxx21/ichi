import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";

import { pourView } from "@/lib/pour-plan";

import { GLASS, innerRadius } from "./glass-shape";
import { MILK, NOISE, OUTPUT, rawMaterial, SHARED_PARS, STUDIO } from "./glsl";
import { drive, REFRACT_LAYER, sharedUniforms, tier } from "./shared";

// The drink inside the glass: one closed body (its side against the glass,
// its surface, its floor) whose shape follows drive.uDrink every frame — the
// level, the surface's radius, the meniscus. Opaque milk: the ice under the
// surface is hidden by depth, and where a cube presses against the glass the
// thin film of milk between them lets it show (the cubes' SDFs, uIceInv). The
// surface carries the rings and swell the streams raise (a bump, not
// geometry), a thin ring of foam at the wall and a waterline around the ice.
// It is drawn into the refraction buffer too, so the glass's thick edges and
// the ice above the surface see it.

const SIDES = 72;
const ROWS = 28;
const RINGS = 16;

/** attribute aPart: x part (0 side, 1 surface, 2 floor), y around (0..1), z up the side / out from the centre (0..1) */
function bodyGeometry(): THREE.BufferGeometry {
  const part: number[] = [];
  const index: number[] = [];
  const grid = (kind: number, rows: number, at: (j: number) => number, faceOut: boolean) => {
    const start = part.length / 3;
    for (let j = 0; j <= rows; j++) {
      for (let i = 0; i <= SIDES; i++) part.push(kind, i / SIDES, at(j));
    }
    const w = SIDES + 1;
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < SIDES; i++) {
        const a = start + j * w + i;
        const b = a + 1;
        const c = a + w;
        const d = c + 1;
        // (u, v) runs counter-clockwise seen from outside for the side and the floor; the surface flips
        if (faceOut) index.push(a, b, c, b, d, c);
        else index.push(a, c, b, b, c, d);
      }
    }
  };
  grid(0, ROWS, (j) => 1 - (1 - j / ROWS) ** 1.4, true);
  grid(1, RINGS, (j) => 1 - (1 - j / RINGS) ** 1.7, false);
  grid(2, 8, (j) => j / 8, true);
  const g = new THREE.BufferGeometry();
  const count = part.length / 3;
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  g.setAttribute("aPart", new THREE.Float32BufferAttribute(part, 3));
  g.setIndex(index);
  return g;
}

const r0 = innerRadius(0);
const slope = (GLASS.r1 - GLASS.r0) / GLASS.height;
const filletR = innerRadius(GLASS.base + GLASS.fillet) - GLASS.fillet;

const GLASS_GLSL = /* glsl */ `
  const float R0I = ${r0.toFixed(5)};
  const float SLOPE = ${slope.toFixed(5)};
  const float BASE = ${GLASS.base.toFixed(4)};
  const float FILLET = ${GLASS.fillet.toFixed(4)};
  const float DOME = ${GLASS.dome.toFixed(4)};
  const float FILLET_R = ${filletR.toFixed(5)};
  const float WALL_FOOT = BASE + FILLET;
  float innerR(float y) { return R0I + SLOPE * y; }
  float floorY(float r) {
    if (r <= FILLET_R) return BASE + DOME * (1.0 - (r / FILLET_R) * (r / FILLET_R));
    float d = min(r - FILLET_R, FILLET);
    return BASE + FILLET - sqrt(FILLET * FILLET - d * d);
  }
`;

const vertexShader = /* glsl */ `
  in vec3 aPart;
  uniform vec4 uDrink;
  varying vec3 vLocal;
  varying vec3 vPos;
  varying vec3 vNrm;
  varying float vPart;
  flat varying vec3 vAxisX;
  flat varying vec3 vAxisZ;
  ${GLASS_GLSL}

  void main() {
    float a = aPart.y * 6.28318531;
    vec2 dir = vec2(sin(a), cos(a));
    float level = uDrink.x;
    vec3 p;
    vec3 n;
    if (aPart.x < 0.5) {
      // the side, against the glass, up to the top of the meniscus
      float y0 = min(WALL_FOOT, level);
      float y = mix(y0, level + uDrink.z, aPart.z);
      float r = level >= WALL_FOOT ? innerR(y) - 0.0012 : uDrink.y;
      p = vec3(dir.x * r, y, dir.y * r);
      n = normalize(vec3(dir.x, -SLOPE, dir.y));
    } else if (aPart.x < 1.5) {
      // the surface: flat, climbing the wall in the meniscus (ripples are a bump in the fragment shader)
      float r = aPart.z * uDrink.y;
      float men = uDrink.z * exp(-(uDrink.y - r) / 0.01);
      p = vec3(dir.x * r, level + men, dir.y * r);
      n = vec3(0.0, 1.0, 0.0);
    } else {
      // the floor, just above the glass's inner floor
      float r = aPart.z * uDrink.y;
      p = vec3(dir.x * r, min(floorY(r) + 0.0006, level), dir.y * r);
      n = vec3(0.0, -1.0, 0.0);
    }
    vLocal = p;
    vec4 world = modelMatrix * vec4(p, 1.0);
    vPos = world.xyz;
    vNrm = normalize(mat3(modelMatrix) * n);
    vPart = aPart.x;
    vAxisX = normalize(mat3(modelMatrix) * vec3(1.0, 0.0, 0.0));
    vAxisZ = normalize(mat3(modelMatrix) * vec3(0.0, 0.0, 1.0));
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const fragmentShader = /* glsl */ `
  ${SHARED_PARS}
  uniform vec4 uDrink;
  uniform vec4 uRipple;
  uniform mat4 uIceInv[6];
  uniform vec4 uIceDim[6];
  uniform float uS;
  uniform int uSteps;      // samples along the eye's ray into the drink (the tier: 2, 3, 4)
  uniform int uBufSteps;   // ...and when drawn into the refraction buffer (seen only blurred, through thick glass)
  uniform vec4 uEsp;       // presence, svh since it landed, swirl (rad), settle
  uniform vec4 uEspShape;  // landing x, z (local), the caramel layer's depth, the drink's height (level − floor)
  varying vec3 vLocal;
  varying vec3 vPos;
  varying vec3 vNrm;
  varying float vPart;
  flat varying vec3 vAxisX;
  flat varying vec3 vAxisZ;
  const float BASE_Y = ${GLASS.base.toFixed(4)};
  const float SLOPE_S = ${slope.toFixed(5)};

  ${NOISE}
  ${STUDIO}
  ${MILK}
  ${OUTPUT}

  // signed distance to the nearest cube (glass-local)
  float iceSdf(vec3 p) {
    float d = 1e3;
    for (int i = 0; i < 6; i++) {
      vec4 dim = uIceDim[i];
      if (dim.w < 0.0) continue;
      vec3 q = (uIceInv[i] * vec4(p, 1.0)).xyz;
      vec3 b = abs(q) - (dim.xyz - dim.w);
      d = min(d, length(max(b, 0.0)) + min(max(b.x, max(b.y, b.z)), 0.0) - dim.w);
    }
    return d;
  }

  // the surface's height above the level: the meniscus, the stream's rings, the swell
  float surfH(vec2 xz) {
    float r = length(xz);
    float men = uDrink.z * exp(-(uDrink.y - r) / 0.01);
    float d = length(xz - uRipple.xy);
    // fine rings running out from where the stream lands
    float rings = sin(d * 150.0 - uS * 2.2) * exp(-d * 8.0) * smoothstep(0.003, 0.02, d) * uRipple.z * 0.0024;
    vec4 n = noise4(vec3(xz * 8.0, uS * 0.045));
    float swell = (n.x + 0.5 * n.y) * uRipple.w * 0.0026;
    float edge = 1.0 - smoothstep(uDrink.y - 0.035, uDrink.y - 0.004, r);
    return men + (rings + swell) * edge;
  }

  vec3 toWorld(vec3 n) {
    return normalize(n.x * vAxisX + vec3(0.0, n.y, 0.0) + n.z * vAxisZ);
  }
  vec3 toLocal(vec3 v) {
    return vec3(dot(v, vAxisX), v.y, dot(v, vAxisZ));
  }

  // ---- the espresso (round 5): a concentration c(p) in 0..1, like ink poured into water — it blooms
  // under the surface where the stream lands, then sinks through the milk as soft ribbons that wind
  // slowly round the glass as they go down (a helix), billowing at their heads, fibrous, translucent
  // where they cross; a caramel layer grows down from the top. After the pour it all settles into the
  // product photo's look: coffee in the upper half grading softly into the milk, a few wisps left.
  // Everything is a function of s (uEsp, uEspShape): scrolling back un-swirls it.

  // the ribbons: x svh after the landing it leaves the bloom, y its angle from the landing point (rad),
  // z how deep it ends (share of the column), w its half-width (scene units; 1 = 10 cm)
  // (their start angles lag behind the landing point: the helix carries each one across the glass's
  // front as it sinks — the visitor sees the turn, not just a head going down)
  const vec4 RIBBON[7] = vec4[7](
    vec4(1.0, -0.55, 0.55, 0.028),
    vec4(6.0, -1.45, 0.82, 0.02),
    vec4(14.0, 0.1, 0.46, 0.032),
    vec4(24.0, -2.2, 0.76, 0.024),
    vec4(36.0, -0.9, 0.62, 0.026),
    vec4(50.0, -1.9, 0.9, 0.019),
    vec4(66.0, -2.9, 0.7, 0.026)
  );
  // each ribbon's own helix (rad of turn per unit of depth: some steep, some lazy, so they cross) and
  // the hook its head curls into (rad, either way)
  const float TWIST[7] = float[7](1.7, 2.6, 1.2, 2.2, 1.5, 2.9, 1.9);
  const float CURL[7] = float[7](0.35, -0.3, 0.45, 0.3, -0.4, 0.25, -0.35);
  const float TWIST_MEAN = 2.0;
  // (round 6) each ribbon its own character, so up close no two read as copies of one shape:
  // x the size of its billowing head, y how far its helix wanders off true (rad), z how often it wanders
  // (per unit of depth), w where along the wander it starts
  const vec4 RVAR[7] = vec4[7](
    vec4(0.070, 0.16, 9.0, 0.0),
    vec4(0.056, 0.09, 15.0, 2.1),
    vec4(0.088, 0.22, 6.5, 4.0),
    vec4(0.062, 0.13, 11.5, 1.3),
    vec4(0.078, 0.19, 8.0, 5.2),
    vec4(0.050, 0.07, 17.0, 3.4),
    vec4(0.066, 0.15, 10.0, 0.7)
  );
  // ...and its own blend of the noise volume's four channels for the wobble of its width and the comb of
  // its fibres: unit weights, so each is as strong as one channel was, but a different field per ribbon
  const vec4 RMIX[7] = vec4[7](
    vec4(0.0, 0.0, 1.0, 0.0),
    vec4(0.6, 0.0, -0.8, 0.0),
    vec4(0.0, -0.6, 0.0, 0.8),
    vec4(0.8, 0.0, 0.0, -0.6),
    vec4(0.0, 0.8, 0.6, 0.0),
    vec4(-0.6, 0.0, 0.0, 0.8),
    vec4(0.0, 0.6, -0.8, 0.0)
  );
  const float PI = 3.14159265;
  const float TAU = 6.28318531;

  float espresso(vec3 p) {
    float H = max(uEspShape.w, 0.1);
    float depth = uDrink.x - p.y;
    float age = uEsp.y;
    // the whole drink turns slowly about the glass's axis (a little more lower down)
    float ang = uEsp.z * (0.75 + 0.25 * clamp(depth / H, 0.0, 1.0));
    float ca = cos(ang);
    float sa = sin(ang);
    vec3 q = vec3(ca * p.x - sa * p.z, p.y, sa * p.x + ca * p.z);
    float sink = age * 0.004;
    // big slow folds (they sink with the ink), a curlier mid field for the billowing edges, and fine
    // fibres combed along the helix
    vec4 w0 = noise4(vec3(q.x * 2.2, p.y * 1.3 + sink, q.z * 2.2) + vec3(0.13, 0.4, 0.71));
    vec4 w1 = noise4(vec3(q.x * 5.5, p.y * 3.2 + sink * 2.0, q.z * 5.5) + vec3(0.61, 0.2, 0.27));
    float hz = -TWIST_MEAN * depth;
    vec2 qh = vec2(cos(hz) * q.x - sin(hz) * q.z, sin(hz) * q.x + cos(hz) * q.z);
    vec4 w2 = noise4(vec3(qh.x * 16.0, p.y * 3.0 + sink * 3.0, qh.y * 16.0) + vec3(0.37, 0.9, 0.05));
    float fibre = 0.62 + 0.55 * w2.w;  // the settled wisps' (the ribbons comb their own)
    // where the point is round the glass, the edges pushed about by the folds and the billows
    float th = atan(q.x, q.z) + 0.38 * w0.x + 0.16 * w1.y;
    float dw = depth + 0.05 * w0.y + 0.022 * w1.x;
    float rr = length(p.xz);
    float landA = atan(uEspShape.x, uEspShape.y);

    float ribbons = 0.0;
    float haze = 0.0;
    // (the bound is made non-constant on purpose: fxc unrolls a constant loop, and seven inlined copies of
    // this body doubled the program's cold compile; as a real loop it costs ~nothing to compile)
    for (int k = 0; k < 7 + min(uSteps, 0); k++) {
      vec4 rb = RIBBON[k];
      float t = age - rb.x;
      if (t <= 0.0) continue;
      // its head sinks fast, then slows (ink loses its momentum); the deep ones take longer
      float front = rb.z * H * (1.0 - exp(-t / (16.0 + 26.0 * rb.z)));
      // (round 6) below its head or above the surface a ribbon adds nothing (tip or hang is 0, and its
      // haze with them): skip the rest — exactly the same picture, less work
      if (dw >= front + 0.025 || dw <= -0.01) continue;
      vec4 rv = RVAR[k];
      // the centre line: a helix that starts at the landing point, wandering a little off true
      // the head billows (a mushroom cap) and hooks round; the stem behind it stays thin
      float hd = (front - dw) / rv.x;
      float head = exp(-hd * hd);
      float phi = landA + rb.y + TWIST[k] * dw + CURL[k] * head + rv.y * sin(dw * rv.z + rv.w);
      // the angle from the centre line, in −π..π (the same as atan(sin, cos) of it, without the trig)
      float dA = mod(th - phi + PI, TAU) - PI;
      float across = dA * max(rr, 0.05);
      float stem = mix(0.55, 1.0, smoothstep(0.35 * front, front, dw));
      float width = rb.w * (1.0 + t / 150.0) * (stem + 1.2 * head) * (0.7 + 0.6 * (0.5 + 0.5 * dot(w1, RMIX[k])));
      float ac = across / width;
      float body = exp(-ac * ac);
      float tip = 1.0 - smoothstep(front - 0.05, front + 0.025, dw);
      float hang = smoothstep(-0.01, 0.04, dw);
      float dilute = mix(1.0, 0.6, smoothstep(30.0, 120.0, t));
      float comb = 0.62 + 0.55 * dot(w2, RMIX[k].wzxy);
      float c = body * tip * hang * dilute * comb * (0.8 + 0.5 * head);
      ribbons = 1.0 - (1.0 - ribbons) * (1.0 - clamp(c, 0.0, 1.0));
      // where a head has passed, a faint tint stays behind in the milk
      haze = max(haze, 0.16 * tip * hang * smoothstep(0.0, 40.0, t) * exp(-abs(across) / (3.0 * width)));
    }

    // the bloom: where the stream lands, a cloud spreading under the surface, and the plume under it
    // while it pours
    float pour = 1.0 - uEsp.w;
    float lr = length(p.xz - uEspShape.xy);
    float bloomR = 0.05 + 0.2 * (1.0 - exp(-age / 22.0)) + 0.03 * w1.x;
    float bloom = exp(-pow(lr / bloomR, 2.0)) * (1.0 - smoothstep(0.03, 0.13 + 0.05 * w0.z, depth));
    float plume = exp(-lr / (0.02 + 0.12 * max(dw, 0.0))) * (1.0 - smoothstep(0.0, 0.35 * H, dw)) * 0.7;
    // the layer that grows down from the top, its underside uneven and soft
    float under = uEspShape.z * (1.0 + 0.35 * w0.x);
    float band = 1.0 - smoothstep(under - 0.04, under + 0.05, dw);
    float c = 1.0 - (1.0 - 0.95 * band) * (1.0 - ribbons) * (1.0 - 0.9 * bloom * pour) * (1.0 - plume * pour) * (1.0 - haze);

    // settled: coffee in the upper half grading into the milk (the photo), marbled at the boundary by
    // the folds, the ribbons left as a few wisps
    float dn = dw / H + 0.09 * w1.y + 0.04 * w0.x;
    float layered = 0.72 * (1.0 - smoothstep(0.32, 0.62, dn)) + 0.12 * (1.0 - smoothstep(0.0, 0.25, dn));
    // the photo's marbling: paler streaks of milk folded through the lower coffee, combed by the swirl
    float marble = smoothstep(0.15, 0.6, w2.x) * smoothstep(0.12, 0.3, dn) * (1.0 - smoothstep(0.5, 0.62, dn));
    layered *= 1.0 - 0.4 * marble;
    float settled = 1.0 - (1.0 - layered) * (1.0 - 0.55 * ribbons * fibre);
    c = mix(c, settled, uEsp.w);
    return clamp(c, 0.0, 1.0) * uEsp.x * step(-0.012, depth);
  }

  // the colour at concentration c: milk → pale caramel → caramel → the deeper brown at the top
  // (linear albedo, sampled from the reference product photo)
  vec3 espRamp(float c) {
    // (round 5: a little warmer, nearer the photo's caramel)
    vec3 col = mix(MILK_ALBEDO, vec3(0.7, 0.44, 0.2), smoothstep(0.0, 0.35, c));
    col = mix(col, vec3(0.46, 0.21, 0.06), smoothstep(0.3, 0.7, c));
    // (the deepest brown kept a little grey: saturated, the tone map pushed it toward red at the edges)
    return mix(col, vec3(0.28, 0.13, 0.05), smoothstep(0.7, 1.0, c));
  }

  // what the eye sees looking into the drink at p0 along d: the clouds near the wall, and fainter the
  // ones behind them (milk hides what is deeper than a few cm), averaged — translucent overlaps
  float espAlong(vec3 p0, vec3 d) {
    float acc = 0.0;
    float wsum = 0.0;
    float w = 1.0;
    int steps = uScreen < 0.5 ? min(uSteps, uBufSteps) : uSteps;
    for (int i = 0; i < steps; i++) {
      float fi = float(i);
      acc += w * espresso(p0 + d * (0.004 + 0.016 * fi * fi));
      wsum += w;
      w *= 0.6;
    }
    return acc / max(wsum, 1e-3);
  }

  // tiny foam bubbles: bright rims, darker centres
  float bubbles(vec2 xz) {
    vec4 n = noise4(vec3(xz * 200.0, 1.7));
    return smoothstep(0.1, 0.45, n.x) * 0.6 + smoothstep(0.2, 0.5, n.y) * 0.5;
  }

  void main() {
    vec3 V = normalize(cameraPosition - vPos);
    vec3 Vl = toLocal(V);
    bool side = vPart < 0.5;
    bool surface = !side && vPart < 1.5;
    vec2 xz = vLocal.xz;
    vec2 out2 = side ? normalize(xz) : vec2(0.0, 1.0);

    // the surface's normal (local): the meniscus, the rings, the swell
    vec3 nL = vec3(0.0, 1.0, 0.0);
    if (surface) {
      float e = 0.0012;
      float h0 = surfH(xz);
      nL = normalize(vec3(-(surfH(xz + vec2(e, 0.0)) - h0) / e, 1.0, -(surfH(xz + vec2(0.0, e)) - h0) / e));
    }
    // once per pixel, for the side and the surface alike (fxc inlines every call: one copy each):
    // how close the ice is, and what the eye sees of the espresso looking into the drink
    vec3 nIn = side ? normalize(vec3(out2.x, -SLOPE_S, out2.y)) : nL;
    vec3 q = side ? vLocal - vec3(out2.x, 0.0, out2.y) * 0.002 : vec3(xz.x, uDrink.x + 0.001, xz.y);
    float dIce = vPart < 1.5 ? iceSdf(q) : 1.0;
    float cEsp = 0.0;
    if (uEsp.x > 0.0 && vPart < 1.5) cEsp = espAlong(vLocal, refract(-Vl, nIn, 0.75));
    vec3 col;

    if (side) {
      // the side: milk against the glass; a cube pressed to the glass shows through the thin film
      vec3 N = normalize(vNrm);
      // (exaggerated: real milk hides ice a few mm in; here cubes within ~3 cm still read, softly)
      float film = 1.0 - exp(-max(dIce, 0.0) * 40.0);
      vec3 irr = milkIrradiance(N, V, 0.0);
      // just under the surface the wall catches the light that enters from above; low down the
      // glass's thick base and the floor's shadow take a little; seen edge-on through the glass it greys
      float lip = smoothstep(uDrink.x - 0.05, uDrink.x + uDrink.z, vLocal.y);
      irr *= (1.0 + 0.12 * lip) * (0.84 + 0.16 * smoothstep(BASE_Y, BASE_Y + 0.35, vLocal.y));
      irr *= mix(0.62, 1.0, sqrt(clamp(dot(N, V), 0.0, 1.0)));
      // looking into the drink through the wall: the espresso's veils and wisps
      vec3 albedo = uEsp.x > 0.0 ? espRamp(cEsp) : MILK_ALBEDO;
      vec3 milk = albedo * irr;
      // the cube, seen through the glass: cooler, clearer, its rounded edges a soft bright line
      float edgeLine = exp(-pow((dIce - 0.006) / 0.004, 2.0));
      vec3 ice = milk * vec3(0.5, 0.56, 0.62) + MILK_ALBEDO * KEY_COLOR * 0.1 * edgeLine * uLights.x;
      col = mix(ice, milk, film);
    } else if (surface) {
      // the surface: a wet mirror over the body, a bright meniscus at the wall, foam, a waterline
      float r = length(xz);
      vec3 N = toWorld(nL);
      float NdV = clamp(dot(N, V), 0.0, 1.0);
      // (once the espresso is in, the top is a fine caramel foam: less of a mirror than the milk was —
      // at the camera's grazing angle the cool back card otherwise turned the coffee's top grey)
      float F = fresnelSchlick(NdV, 0.025) * (1.0 - 0.72 * uEsp.x);
      vec3 R = reflect(-V, N);
      vec3 irrS = milkIrradiance(N, V, 0.0);
      // the top a shade cooler and darker than its lit side (the studio's dark ceiling in it): the edge
      // between them reads as a liquid's volume; darker still so the wet reflections stand out
      // (coffee: the top a touch deeper than the side, as in the photo — it faces the top light, and lit as
      // brightly as the milk was it read salmon)
      vec3 albedo = uEsp.x > 0.0 ? espRamp(min(cEsp * 1.15, 1.0)) : MILK_ALBEDO * vec3(0.84, 0.88, 0.95);
      vec3 body = albedo * irrS * (0.94 - 0.14 * uEsp.x);
      // a crisp mirror: the cards, and (light linking, as in a product shoot) two tall strip softboxes
      // behind the glass that light only the drink's top — two defined bars the ripples bend
      vec3 spec = studioEnv(R, 0.01);
      spec += vec3(1.0, 0.98, 0.95) * (3.0 * uLights.z) * (
        softRect(R, normalize(vec3(-0.3, 0.42, -0.86)), normalize(vec3(-0.86, 0.0, 0.3)), vec3(0.0, 1.0, 0.0), vec2(0.04, 0.3), 0.012) +
        softRect(R, normalize(vec3(0.26, 0.42, -0.87)), normalize(vec3(-0.87, 0.0, -0.26)), vec3(0.0, 1.0, 0.0), vec2(0.03, 0.3), 0.012));
      // the meniscus: the liquid climbs the wall in a thin bright line all round
      float men = exp(-pow((uDrink.y - r - 0.0035) / 0.0028, 2.0));
      vec3 menCol = (KEY_COLOR * 0.9 * uLights.x + vec3(1.0, 0.98, 0.95) * 0.8 * uLights.z + RIM_COLOR * 0.5 * uLights.y) * men;
      // a golden foam where the espresso lands while it pours
      float crema = uEsp.x * exp(-length(xz - uEspShape.xy) / 0.06) * (1.0 - uEsp.w) * 0.8;

      float wobble = 0.5 + 0.5 * noise4(vec3(xz * 26.0, 0.7)).z;
      float foamW = 0.004 + 0.009 * wobble;
      float foam = smoothstep(uDrink.y - foamW, uDrink.y - 0.002, r);
      float waterline = exp(-max(dIce, 0.0) / 0.0032) * step(-0.004, dIce);
      foam = max(foam, waterline * 0.7);
      // a few bubbles where the stream plunges
      float plunge = exp(-length(xz - uRipple.xy) / 0.025) * uRipple.z;
      foam = max(foam, plunge * 0.8);
      foam *= 0.55 + 0.45 * bubbles(xz);
      vec3 foamCol = milkLight(vec3(nL.x, 1.0, nL.z), V, 0.0) * 1.08;

      vec3 cremaCol = vec3(0.54, 0.34, 0.16) * irrS;
      body = mix(body, cremaCol, crema);
      // (a coffee top is a film of fine caramel foam: what it mirrors comes back warm, not the cool cards —
      // the cool mirror over brown read mauve)
      spec *= mix(vec3(1.0), vec3(1.0, 0.72, 0.46), uEsp.x);
      col = body * (1.0 - F) + spec * F + menCol * (0.35 + 0.65 * F);
      foamCol = mix(foamCol, cremaCol * 1.1, max(crema, smoothstep(0.4, 1.0, cEsp) * 0.6));
      col = mix(col, foamCol, clamp(foam, 0.0, 1.0) * 0.8);
    } else {
      // the floor (seen only through the glass's thick base)
      col = milkLight(normalize(vNrm), V, 0.0) * 0.55;
    }

    gl_FragColor = pourOut(col, 1.0);
  }
`;

export function Liquid() {
  const meshRef = useRef<THREE.Mesh>(null);
  const liquid = useMemo(() => {
    const geometry = bodyGeometry();
    const material = rawMaterial({
      vertexShader,
      fragmentShader,
      uniforms: sharedUniforms({
        uSteps: tier.uSteps,
        uBufSteps: tier.uBufSteps,
        uEsp: drive.uEsp,
        uEspShape: drive.uEspShape,
        uDrink: drive.uDrink,
        uRipple: drive.uRipple,
        uIceInv: drive.uIceInv,
        uIceDim: drive.uIceDim,
        uS: drive.uS,
      }),
    });
    material.name = "pour-liquid";
    return { geometry, material };
  }, []);
  useEffect(
    () => () => {
      liquid.geometry.dispose();
      liquid.material.dispose();
    },
    [liquid],
  );
  useFrame(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    // nothing poured yet: nothing to draw
    mesh.visible = pourView.onScreen && drive.uDrink.value.x > GLASS.base + 0.0015;
  }, -1);
  return (
    <mesh
      ref={meshRef}
      geometry={liquid.geometry}
      material={liquid.material}
      frustumCulled={false}
      renderOrder={8}
      onUpdate={(m) => m.layers.enable(REFRACT_LAYER)}
    />
  );
}
