// GLSL shared by the pour's shaders (all ours, written for this scene).
//
// The studio is analytic: the backdrop shader lights the sweep with it, and
// the glass, the ice, the liquid and the drops reflect the very same light
// cards through studioEnv(), so every highlight sits where a card is. No HDR,
// no cube map, no download. World space: the glass stands at the origin on
// the floor (y = 0); the camera looks from +z toward −z.
//
// Round 4 (first-visit compile): every pour shader is a RawShaderMaterial
// (GLSL ES 3.00). three keys a raw program by its source alone, so the
// screen and the refraction buffer share one program (a ShaderMaterial
// compiles one per tone mapping / colour space / side / skinning), and the
// tiers and kinds are uniforms, never #defines: one program per shader, and
// stepping down a tier never compiles. The output (tone map, sRGB, dither)
// is ours, switched by uScreen. Noise is a texture fetch (a baked 3D volume),
// and loops run to uniform bounds (fxc compiles them as loops, unrolled
// they took seconds).

import * as THREE from "three";

/** what three's ShaderMaterial would declare (vertex) — RawShaderMaterial adds nothing */
export const RAW_VERTEX = /* glsl */ `
  precision highp float;
  precision highp int;
  precision highp sampler3D;
  uniform mat4 modelMatrix;
  uniform mat4 viewMatrix;
  uniform mat4 projectionMatrix;
  uniform vec3 cameraPosition;
  #define attribute in
  #define varying out
  #define texture2D texture
`;

/** ...and the fragment side, with our own output variable */
export const RAW_FRAGMENT = /* glsl */ `
  precision highp float;
  precision highp int;
  precision highp sampler3D;
  uniform mat4 viewMatrix;
  uniform vec3 cameraPosition;
  #define varying in
  #define texture2D texture
  out highp vec4 pc_fragColor;
  #define gl_FragColor pc_fragColor
`;

/** a RawShaderMaterial (GLSL3) with the preludes */
export function rawMaterial(parameters: THREE.ShaderMaterialParameters & { vertexShader: string; fragmentShader: string }) {
  return new THREE.RawShaderMaterial({
    ...parameters,
    glslVersion: THREE.GLSL3,
    vertexShader: RAW_VERTEX + parameters.vertexShader,
    fragmentShader: RAW_FRAGMENT + parameters.fragmentShader,
  });
}

/** uniforms every pour shader shares (the same objects, updated once per frame) */
export const SHARED_PARS = /* glsl */ `
  uniform vec4 uLights;   // dimmers 0..1: key, rims, top, studio ambient
  uniform vec4 uSweep;    // a vertical strip light crossing the set: x azimuth (rad), y strength, z width
  uniform vec3 uSweepDir; // ...its centre's direction and frame (pour-scene.tsx, per frame)
  uniform vec3 uSweepRight;
  uniform vec3 uSweepUp;
  uniform vec4 uViewport; // the View's viewport in drawing-buffer px (x, y, w, h)
  uniform float uScreen;  // 1: drawing to the screen (tone map, sRGB, dither); 0: the refraction buffer (linear)
  uniform float uExposure;
  uniform highp sampler3D uNoise;
`;

export const NOISE = /* glsl */ `
  // four independent gradient-noise fields (lattice 1, range about ±0.9), baked in a tiling 3D volume:
  // one fetch instead of eight hashed gradients (noise3d.ts). Explicit LOD: safe in loops.
  vec4 noise4(vec3 p) {
    return textureLod(uNoise, p * 0.125, 0.0) * 1.8 - 0.9;
  }
  float gnoise(vec3 p) {
    return noise4(p).w;
  }
  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }
`;

/**
 * The output: on the screen, three's Neutral tone mapping at the stage's
 * exposure, sRGB, and a dither of ±half an 8-bit step (no bands); into the
 * refraction buffer, linear as it is.
 */
export const OUTPUT = /* glsl */ `
  vec3 pourToneMap(vec3 color) {
    const float StartCompression = 0.8 - 0.04;
    const float Desaturation = 0.15;
    color *= uExposure;
    float x = min(color.r, min(color.g, color.b));
    float offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
    color -= offset;
    float peak = max(color.r, max(color.g, color.b));
    if (peak < StartCompression) return color;
    float d = 1.0 - StartCompression;
    float newPeak = 1.0 - d * d / (peak + d - StartCompression);
    color *= newPeak / peak;
    float g = 1.0 - 1.0 / (Desaturation * (peak - newPeak) + 1.0);
    return mix(color, vec3(newPeak), g);
  }
  vec3 pourSrgb(vec3 c) {
    c = max(c, 0.0);
    return mix(pow(c, vec3(0.41666)) * 1.055 - vec3(0.055), c * 12.92, vec3(lessThanEqual(c, vec3(0.0031308))));
  }
  float pourDitherNoise() {
    return fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
  }
  // lit colour (linear, before exposure)
  vec4 pourOut(vec3 col, float alpha) {
    if (uScreen < 0.5) return vec4(col, alpha);
    return vec4(pourSrgb(pourToneMap(col)) + pourDitherNoise() / 255.0, alpha);
  }
  // a display colour (linear, no tone mapping: the page's own background)
  vec4 pourOutDisplay(vec3 col, float alpha) {
    if (uScreen < 0.5) return vec4(col, alpha);
    return vec4(pourSrgb(col), alpha);
  }
`;

// ---- the light cards: direction (the card's centre) and its frame, worked out here once
type Card = { fwd: THREE.Vector3; right: THREE.Vector3; up: THREE.Vector3 };
function card(x: number, y: number, z: number): Card {
  const fwd = new THREE.Vector3(x, y, z).normalize();
  const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize();
  const up = new THREE.Vector3().crossVectors(right, fwd);
  return { fwd, right, up };
}
const v3 = (v: THREE.Vector3) => `vec3(${v.x.toFixed(5)}, ${v.y.toFixed(5)}, ${v.z.toFixed(5)})`;
const cardGlsl = (name: string, c: Card) =>
  `const vec3 ${name}_DIR = ${v3(c.fwd)};\n  const vec3 ${name}_RIGHT = ${v3(c.right)};\n  const vec3 ${name}_UP = ${v3(c.up)};`;

const KEY = card(-0.5306, 0.6061, 0.5926);
const RIM_L = card(-0.8, 0.28, -0.53);
const RIM_R = card(0.82, 0.24, -0.52);
const LOW = card(0.5741, -0.2079, 0.7919);
const BACK = card(0, 0.3162, -0.9487);

/**
 * The light cards, as directions from the set (the same layout lights the
 * backdrop in studio.tsx): a big soft box front-left and high, two thin
 * cool strips behind (they draw the glass's edges), a round top light (the
 * liquid's surface), a low warm card front-right (the floor's sheen) and the
 * moving sweep strip.
 */
export const STUDIO = /* glsl */ `
  ${cardGlsl("KEY", KEY)}
  ${cardGlsl("RIM_L", RIM_L)}
  ${cardGlsl("RIM_R", RIM_R)}
  ${cardGlsl("LOW", LOW)}
  ${cardGlsl("BACK", BACK)}
  const vec3 KEY_COLOR = vec3(1.0, 0.95, 0.88);
  const vec3 RIM_COLOR = vec3(0.78, 0.88, 1.0);
  const vec3 WALL_LIN = vec3(0.0844);

  // a soft rectangle of light seen in direction d (fwd: its centre; right, up: its frame)
  // (branch-free: fxc compiles an early return in each inlined copy as flow control, slowly)
  float softRect(vec3 d, vec3 fwd, vec3 right, vec3 up, vec2 halfSize, float soft) {
    float f = dot(d, fwd);
    vec2 e = abs(vec2(dot(d, right), dot(d, up))) / max(f, 1e-3) - halfSize;
    vec2 k = clamp((e + soft) / (2.0 * soft), 0.0, 1.0);
    k = k * k * (3.0 - 2.0 * k);
    return (1.0 - k.x) * (1.0 - k.y) * step(0.0, f);
  }

  // radiance of the studio in direction d (linear, before exposure); rough 0..1 blurs the cards;
  // w weighs the cards: x the key and the low card, y the rim strips, z the top and back lights
  vec3 studioEnvW(vec3 d, float rough, vec3 w) {
    float soft = 0.015 + rough * 0.5;
    float k = 1.0 / (1.0 + rough * 3.0);
    // the sweep around: the wall, darker toward the floor and the dark top
    float h = d.y;
    vec3 col = WALL_LIN * (0.35 + 0.65 * smoothstep(-0.6, 0.05, h)) * (1.0 - 0.75 * smoothstep(0.1, 0.85, h));
    col *= 0.55 * uLights.w;
    vec3 lk = w * k * uLights.xyz;
    // key soft box (wide, a little rounded at the corners by its softness)
    col += KEY_COLOR * (5.5 * lk.x) * softRect(d, KEY_DIR, KEY_RIGHT, KEY_UP, vec2(0.42, 0.55), soft + 0.04);
    // two rim strips
    col += RIM_COLOR * (7.0 * lk.y) * softRect(d, RIM_L_DIR, RIM_L_RIGHT, RIM_L_UP, vec2(0.07, 0.85), soft);
    col += RIM_COLOR * (5.5 * lk.y) * softRect(d, RIM_R_DIR, RIM_R_RIGHT, RIM_R_UP, vec2(0.06, 0.85), soft);
    // the low warm card and the soft back card
    col += vec3(1.0, 0.9, 0.78) * (1.1 * lk.x) * softRect(d, LOW_DIR, LOW_RIGHT, LOW_UP, vec2(0.55, 0.26), soft + 0.08);
    col += vec3(0.92, 0.95, 1.0) * (0.9 * lk.z) * softRect(d, BACK_DIR, BACK_RIGHT, BACK_UP, vec2(1.1, 0.35), soft + 0.25);
    // round top light (a disc about 20° across, straight up)
    col += vec3(1.0, 0.98, 0.95) * (2.6 * lk.z) * smoothstep(0.93 - soft, 0.95 + soft * 0.5, h);
    // the moving strip (the light sweep): its frame comes in uniforms (uSweepFrame), worked out once
    // per frame on the CPU, not per pixel
    col += vec3(1.0, 0.97, 0.92) * (10.0 * k * uSweep.y) * softRect(d, uSweepDir, uSweepRight, uSweepUp, vec2(uSweep.z, 1.1), soft);
    return col;
  }
  vec3 studioEnv(vec3 d, float rough) {
    return studioEnvW(d, rough, vec3(1.0));
  }

  // the cards as a very rough surface facing N sees them (≈ studioEnv(N, 0.6)): lobes, no rectangles —
  // for bevels, mist and fill, where a full studioEnv would only cost compile time (fxc inlines each call)
  vec3 studioDiffuse(vec3 N) {
    float key = max(dot(N, KEY_DIR), 0.0);
    float rl = max(dot(N, RIM_L_DIR), 0.0);
    float rr = max(dot(N, RIM_R_DIR), 0.0);
    float low = max(dot(N, LOW_DIR), 0.0);
    float back = max(dot(N, BACK_DIR), 0.0);
    vec3 col = WALL_LIN * (0.35 + 0.65 * smoothstep(-0.6, 0.05, N.y)) * 0.55 * uLights.w;
    col += KEY_COLOR * (1.9 * key * key * uLights.x);
    col += RIM_COLOR * (1.1 * (rl * rl * rl * rl + 0.8 * rr * rr * rr * rr) * uLights.y);
    col += vec3(1.0, 0.9, 0.78) * (0.35 * low * low * uLights.x);
    col += vec3(0.92, 0.95, 1.0) * (0.3 * back * back * uLights.z);
    col += vec3(1.0, 0.98, 0.95) * (0.9 * smoothstep(0.6, 1.0, N.y) * uLights.z);
    return col;
  }

  float fresnelSchlick(float cosT, float f0) {
    return f0 + (1.0 - f0) * pow(1.0 - cosT, 5.0);
  }

  // where this fragment is inside the View, 0..1 (for the refraction buffer)
  vec2 viewUv() {
    return (gl_FragCoord.xy - uViewport.xy) / uViewport.zw;
  }
`;

/** the shared vertex shader for meshes that only need world position and normal */
export const WORLD_VERTEX = /* glsl */ `
  in vec3 position;
  in vec3 normal;
  varying vec3 vPos;
  varying vec3 vNrm;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vPos = world.xyz;
    vNrm = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

/**
 * Milk: a satin body that scatters light deep inside it. Wrapped key (light
 * bleeds past the terminator), the round top light, a blurred image of the
 * cards as fill, and a little light through thin parts (the stream's edges,
 * the splash's sheet) from the rims behind. Needs STUDIO.
 */
export const MILK = /* glsl */ `
  const vec3 MILK_ALBEDO = vec3(0.82, 0.79, 0.735);
  vec3 milkIrradiance(vec3 N, vec3 V, float thin) {
    // deep scattering: the key wraps far past the terminator
    float key = max((dot(N, KEY_DIR) + 0.4) / 1.4, 0.0);
    float top = max((N.y + 0.6) / 1.6, 0.0);
    float low = max((dot(N, LOW_DIR) + 0.3) / 1.3, 0.0);
    // (the blurred cards as fill: their mean, not a second studioEnv per pixel)
    vec3 light = KEY_COLOR * (0.86 * key * uLights.x)
      + vec3(1.0, 0.98, 0.95) * (0.3 * top * uLights.z)
      + vec3(1.0, 0.9, 0.78) * (0.14 * low * uLights.x)
      + (KEY_COLOR * 0.05 * uLights.x + RIM_COLOR * 0.04 * uLights.y + 0.03 * uLights.z) * (0.6 + 0.4 * N.y)
      + WALL_LIN * 0.26 * uLights.w;
    // the rims shine through where it is thin
    float back = max(dot(-V, normalize(RIM_L_DIR + RIM_R_DIR)), 0.0);
    light += RIM_COLOR * (0.25 + 0.6 * back) * thin * uLights.y * 0.5;
    return light;
  }
  vec3 milkLight(vec3 N, vec3 V, float thin) {
    return MILK_ALBEDO * milkIrradiance(N, V, thin);
  }
`;
