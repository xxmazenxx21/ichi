import { useEffect, useMemo } from "react";
import * as THREE from "three";

import { WORDMARK_VIEWBOX, type BrandGlyph } from "@/components/brand/brand-paths";

import { GLASS, glassProfile, latheGeometry, outerRadius } from "./glass-shape";
import { NOISE, OUTPUT, rawMaterial, SHARED_PARS, STUDIO } from "./glsl";
import { drive, sharedUniforms, tier } from "./shared";

// The glass: a lathe with real wall thickness, a thick base and a rolled rim
// (glass-shape.ts), drawn after everything inside it. Transparent and
// premultiplied: what is behind (the liquid, the ice, the studio) is already
// on screen; the glass adds its reflections (the studio's cards), darkens a
// little, and where it is thick — the silhouette band and the solid base —
// shows the refraction buffer bent through it (chromatic aberration on high).
// Low tier: no buffer; the thick parts show the studio refracted analytically.
//
// The outer wall can carry a vertical print, reading top to bottom (PRINT_GLYPHS).
// It is blank today.

/** where the print sits: centred on the front (angle 0 faces +z), from y0 up to y0 + length */
const PRINT = { length: 0.5, y0: 0.44 };
// TODO(ichi): print the client's wordmark: WORDMARK_LETTERS from brand-paths.ts, its colour in INK below
const PRINT_GLYPHS: readonly BrandGlyph[] = [];

const vertexShader = /* glsl */ `
  in vec3 position;
  in vec3 normal;
  attribute float aSurf;
  attribute float aAngle;
  varying vec3 vPos;
  varying vec3 vNrm;
  varying float vSurf;
  varying float vAngle;
  varying float vY;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vPos = world.xyz;
    vNrm = normalize(mat3(modelMatrix) * normal);
    vSurf = aSurf;
    vAngle = aAngle;
    vY = position.y;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const fragmentShader = /* glsl */ `
  ${SHARED_PARS}
  uniform sampler2D uRefraction;
  uniform float uHasRefraction;
  uniform float uCA;
  uniform sampler2D uPrint;
  uniform vec4 uPrintBox;   // x: angular height of the letters, y: y top, z: length, w: radius at the middle
  uniform float uCondense;  // 0..1 beads on the outside (cold liquid)
  uniform float uFill;      // the liquid's top (y), for the condensation
  uniform float uS;
  varying vec3 vPos;
  varying vec3 vNrm;
  varying float vSurf;
  varying float vAngle;
  varying float vY;

  ${NOISE}
  ${STUDIO}
  ${OUTPUT}

  const float BASE_Y = ${GLASS.base.toFixed(4)};
  const vec3 INK = vec3(0.0242);

  // what is behind, bent by off; with a touch of chromatic aberration on high (uCA > 0, a uniform: the
  // tiers share one program). (Explicit LOD: the buffer has no mips, and this runs in loops.)
  vec3 sampleBehind(vec2 uv, vec2 off) {
    vec3 c = textureLod(uRefraction, uv + off, 0.0).rgb;
    // (the far wall, seen through the near one, gets one tap: its fringe would not show)
    if (uCA > 0.0 && gl_FrontFacing) {
      c.r = textureLod(uRefraction, uv + off * (1.0 + uCA), 0.0).r;
      c.b = textureLod(uRefraction, uv + off * (1.0 - uCA), 0.0).b;
    }
    return c;
  }

  // ---- condensation: water beads on the cold outer wall
  // one layer of beads in cells of size cell: (bead-space position −1..1 inside, radius in cells, 1 if present)
  vec4 beadAt(vec2 p, float cell, float seed, float amount) {
    vec2 g = p / cell;
    vec2 id = floor(g);
    vec2 f = g - id;
    float h1 = hash12(id + seed);
    float h2 = hash12(id + seed + 17.3);
    float h3 = hash12(id + seed + 41.7);
    // each bead appears at its own moment as the wall gets wetter, and grows a little after
    float grow = smoothstep(h3 * 0.8, h3 * 0.8 + 0.3, amount);
    float r = mix(0.1, 0.4, h1 * h1 * h1) * grow;
    vec2 c = 0.5 + (vec2(h2, fract(h3 * 7.13)) - 0.5) * (1.0 - 2.0 * r);
    return vec4((f - c) / max(r, 1e-4), r, step(0.03, r));
  }

  // a bead is a tiny water lens: it flips and darkens what is behind, has a dark rim (it bends the dark
  // studio in), a bright caustic on the side away from the key, and a sharp catch-light
  void shadeBead(vec2 d, float alpha, vec3 N, vec3 V, vec2 off, inout vec3 col, inout float transmit) {
    float l = length(d);
    float z = sqrt(max(1.0 - l * l, 0.0));
    vec3 T = normalize(cross(vec3(0.0, 1.0, 0.0), N));
    vec3 B = cross(N, T);
    vec3 bn = normalize(N * z + (T * d.x + B * d.y) * 0.9);
    float bF = fresnelSchlick(clamp(dot(bn, V), 0.0, 1.0), 0.02);
    vec3 bR = reflect(-V, bn);
    vec3 spec = studioEnv(bR, 0.015) * bF * 1.6;
    float rim = smoothstep(0.45, 1.0, l);
    vec3 kv = normalize((viewMatrix * vec4(KEY_DIR, 0.0)).xyz);
    float caustic = smoothstep(0.35, 0.85, l) * smoothstep(0.1, 0.7, -dot(d, normalize(kv.xy))) * 0.3 * uLights.x;
    vec3 beadCol;
    float beadT;
    if (uHasRefraction > 0.5) {
      vec3 bnv = normalize((viewMatrix * vec4(bn, 0.0)).xyz);
      vec3 seen = sampleBehind(viewUv(), off - bnv.xy * 0.035 * vec2(uViewport.w / uViewport.z, 1.0));
      beadCol = seen * 0.92 * (1.0 - 0.7 * rim) * (1.0 - bF) + spec + KEY_COLOR * caustic;
      beadT = 0.0;
    } else {
      beadCol = spec + KEY_COLOR * caustic;
      beadT = 0.95 * (1.0 - 0.6 * rim);
    }
    col = mix(col, beadCol, alpha);
    transmit = mix(transmit, beadT, alpha);
  }


  void main() {
    bool outerSurf = vSurf > 0.5 && vSurf < 2.5;
    bool baseSurf = vSurf < 0.5 || vSurf > 3.5;
    vec3 N = normalize(vNrm) * (gl_FrontFacing ? 1.0 : -1.0);
    vec3 V = normalize(cameraPosition - vPos);
    float NdV = clamp(dot(N, V), 0.0, 1.0);
    float F = fresnelSchlick(NdV, 0.045);
    vec3 R = reflect(-V, N);
    // the back wall (seen through the glass) mirrors the key and the low card as a tall bright band in
    // the middle of the glass: there only the side strips (clean edge lines) and a faint key
    bool backWall = (vSurf > 2.5 && vSurf < 3.5) == gl_FrontFacing;
    // the cards as the glass sees them: the key softened, the side strips a little stronger (the edges)
    vec3 cards = backWall ? vec3(0.12, 0.8, 0.5) : vec3(0.55, 1.3, 1.0);
    // the solid base's top (the inner floor) is seen at a grazing angle: keep its mirror softer
    // specular antialiasing: where the normal turns faster than a pixel (the rolled rim from afar) the
    // mirror blurs to match, so its highlight stays a line instead of breaking into dots
    float aa = clamp(length(fwidth(N)) * 1.3, 0.0, 0.35);
    vec3 refl = studioEnvW(R, (vSurf > 3.5 ? 0.25 : 0.02) + aa, cards) * (vSurf > 3.5 ? 0.5 : 1.0);

    // where the glass is thick to the eye: the silhouette band and the solid base
    float edge = 1.0 - smoothstep(0.06, 0.42, NdV);
    float solid = baseSurf ? 1.0 : (outerSurf ? 1.0 - smoothstep(BASE_Y - 0.012, BASE_Y + 0.008, vY) : 0.0);
    float w = clamp(max(edge * 0.9, solid * 0.82), 0.0, 1.0);
    // low tier (no buffer): the drink must still show through the thick edges, only tinted
    if (vY < uFill + 0.01) w *= mix(0.35, 1.0, uHasRefraction);

    // what is behind, bent
    vec3 Nv = normalize((viewMatrix * vec4(N, 0.0)).xyz);
    vec2 off = -Nv.xy * (0.012 + 0.05 * edge + 0.07 * solid) * vec2(uViewport.w / uViewport.z, 1.0);
    // (uHasRefraction eases between 0 and 1 when the tier changes on screen: the two looks blend)
    vec3 behind = vec3(0.0);
    if (uHasRefraction > 0.0) behind = sampleBehind(viewUv(), off);
    // low tier: the studio itself, seen through a lens
    if (uHasRefraction < 1.0) behind = mix(studioEnv(refract(-V, N, 0.67), 0.35) * 0.45, behind, uHasRefraction);
    // thick glass is faintly sea-green
    behind *= mix(vec3(1.0), vec3(0.9, 0.97, 0.95), w);

    if (backWall) refl *= 0.6;
    vec3 col = behind * w * (1.0 - F) + refl * F;
    float transmit = (1.0 - w) * (1.0 - F) * 0.965;

    // the print (outer wall), seen from the front or through the glass
    if (outerSurf) {
      float a = vAngle > 3.14159265 ? vAngle - 6.28318531 : vAngle;
      float v = a / uPrintBox.x + 0.5;
      float u = (uPrintBox.y - vY) / uPrintBox.z;
      if (u > 0.0 && u < 1.0 && v > 0.0 && v < 1.0) {
        float ink = texture(uPrint, vec2(u, v)).a;
        // matte ink under the glass's own gloss; seen through the glass it is a shade darker
        float lit = 0.35 + 0.75 * max(dot(N, KEY_DIR), 0.0) * uLights.x + 0.15 * uLights.w;
        vec3 inkCol = INK * lit * (gl_FrontFacing ? 1.0 : 0.6);
        col = mix(col, inkCol * (1.0 - F) + refl * F, ink * 0.96);
        transmit = mix(transmit, 0.0, ink * 0.96);
      }
    }

    // condensation (outer wall, below the drink's top): a faint mist once the ice is in, beads in the
    // finish, and four drops that let go one after another and slide down, wiping a track
    if (outerSurf && gl_FrontFacing && uCondense > 0.001) {
      float wet = uCondense * (1.0 - smoothstep(uFill - 0.03, uFill + 0.05, vY)) * smoothstep(0.02, 0.08, vY);
      vec2 sp = vec2(vAngle * uPrintBox.w, vY);
      float px = max(fwidth(sp.x), fwidth(sp.y));
      float track = 0.0;
      vec3 dropHit = vec3(0.0, 0.0, -1.0);
      // the drops exist only in the finish (from s 516)
      for (int k = 0; k < (uS > 512.0 ? 4 : 0); k++) {
        float fk = float(k);
        // around the front (the print faces the camera at the end, at angle 0), clear of the print
        float a0 = k == 0 ? 5.78 : (k == 1 ? 0.46 : (k == 2 ? 0.98 : 5.3));
        float x0 = (a0 + 0.08 * hash12(vec2(fk, 2.0))) * uPrintBox.w;
        float y0 = uFill - 0.06 - 0.14 * hash12(vec2(fk, 5.0));
        float t = clamp((uS - 516.0 - 14.0 * fk) / 44.0, 0.0, 1.0);
        float y = y0 - 0.42 * t * t * (0.5 + 0.5 * t);
        float dx = sp.x - x0 - 0.003 * sin(sp.y * 55.0 + fk * 2.1) * step(0.0, y0 - sp.y);
        float rd = 0.0062 + 0.0012 * hash12(vec2(fk, 9.0));
        track = max(track, step(0.001, t) * step(y, sp.y) * step(sp.y, y0) * (1.0 - smoothstep(rd * 0.45, rd * 0.75, abs(dx))));
        vec2 rel = vec2(dx, (sp.y - y) * mix(1.0, 0.75, step(0.001, t) * step(t, 0.999))) / rd;
        float present = smoothstep(0.55, 0.75, wet / max(uCondense, 1e-3) * uCondense);
        if (dot(rel, rel) < 1.0 && present > 0.0) dropHit = vec3(rel, present);
      }
      float dry = 1.0 - track;
      // the mist: beads too small to see, a slight frost
      float mist = wet * dry * (0.35 + 0.65 * smoothstep(0.0, 0.3, uCondense));
      col += studioDiffuse(N) * 0.05 * mist;
      transmit *= 1.0 - 0.1 * mist;
      // beads: two layers of different sizes; skipped where they would be under ~1.5 px
      float amount = clamp((uCondense - 0.2) / 0.8, 0.0, 1.0) * wet / max(uCondense, 1e-3) * dry;
      // (none before uCondense passes 0.2: a uniform bound, so the whole draw skips them alike)
      // (one bead is shaded per pixel, the strongest: fxc inlines each call, and a second copy of the
      // bead's optics cost a quarter of the glass's compile)
      vec2 beadD = vec2(0.0);
      float beadA = 0.0;
      for (int j = 0; j < (uCondense > 0.2 ? 2 : 0); j++) {
        float cell = j == 0 ? 0.016 : 0.0075;
        vec4 b = beadAt(sp + float(j) * vec2(0.0037, 0.0051), cell, 1.0 + 9.0 * float(j), amount);
        float rpx = b.z * cell / max(px, 1e-6);
        if (b.w > 0.5 && rpx > 0.6) {
          float l = length(b.xy);
          float alpha = (1.0 - smoothstep(1.0 - 1.2 / rpx, 1.0, l)) * smoothstep(0.6, 1.6, rpx);
          if (alpha > beadA) {
            beadA = alpha;
            beadD = b.xy;
          }
        }
      }
      if (dropHit.z > 0.0) {
        float l = length(dropHit.xy);
        float rpx = 0.0065 / max(px, 1e-6);
        float alpha = (1.0 - smoothstep(1.0 - 1.2 / rpx, 1.0, l)) * dropHit.z;
        if (alpha > beadA) {
          beadA = alpha;
          beadD = dropHit.xy;
        }
      }
      if (beadA > 0.0) shadeBead(beadD, beadA, N, V, off, col, transmit);
    }

    gl_FragColor = pourOut(col, 1.0 - transmit);
  }
`;

/** the print, white on clear, reading left → right (the shader turns it top → bottom) */
function printTexture(): THREE.CanvasTexture {
  const [vx, vy, vw, vh] = WORDMARK_VIEWBOX.split(" ").map(Number);
  const width = 1024;
  const pad = 0.08;
  const scale = (width * (1 - 2 * pad)) / vw;
  const height = Math.ceil(vh * scale * (1 + 2 * pad));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.translate(width * pad, height * pad * 0.9);
    ctx.scale(scale, scale);
    ctx.translate(-vx, -vy);
    ctx.fillStyle = "#ffffff";
    for (const glyph of PRINT_GLYPHS) ctx.fill(new Path2D(glyph.d));
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

export function Glass() {
  // (the tier's switches are shared uniforms, `tier`: stepping down never builds a new program)
  const glass = useMemo(() => {
    const geometry = latheGeometry(glassProfile(), 96);
    const print = printTexture();
    const image = print.image as HTMLCanvasElement;
    const aspect = image.width / image.height;
    const midY = PRINT.y0 + PRINT.length / 2;
    const letterHeight = PRINT.length / aspect;
    const uniforms = sharedUniforms({
      uHasRefraction: tier.uHasRefraction,
      uCA: tier.uCA,
      uPrint: { value: print },
      uPrintBox: {
        value: new THREE.Vector4(letterHeight / outerRadius(midY), PRINT.y0 + PRINT.length, PRINT.length, outerRadius(midY)),
      },
      uCondense: drive.uCondense,
      uFill: drive.uFill,
      uS: drive.uS,
    });
    const material = rawMaterial({
      vertexShader,
      fragmentShader,
      uniforms,
      transparent: true,
      premultipliedAlpha: true,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    material.name = "pour-glass";
    return { geometry, material, print };
  }, []);

  useEffect(
    () => () => {
      glass.geometry.dispose();
      glass.material.dispose();
      glass.print.dispose();
    },
    [glass],
  );
  return (
    <mesh geometry={glass.geometry} material={glass.material} renderOrder={20} frustumCulled={false} />
  );
}
