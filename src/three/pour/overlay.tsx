import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";

import { rawMaterial } from "./glsl";
import { pourLink } from "../pour-link";
import { captureViewport, drive, shared } from "./shared";

// Two full-screen triangles that frame the pour's View.
//
// The mask (drawn first): while the hero still shows, the pour may only draw
// inside the iris that opens from the hero's cup. It writes depth — far
// inside the circle, near outside — so everything after it is depth-tested
// away outside the circle. (drei's View does not clear depth between Views,
// so this also resets the hero's depth inside the circle.) It also records
// the View's viewport for the shaders that sample the refraction buffer.
//
// The overlay (drawn last): the lens's rim (a thin bright line with a soft
// inner shadow — it also hides the mask's stair-stepped edge), the finish
// (vignette + grain, mid/high) inside the circle, and the page's background rising
// at the end. Colours here are display values: the curtain must be the page's
// --color-cream exactly.

function fullScreenTriangle() {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  return g;
}

const vertexShader = /* glsl */ `
  in vec3 position;
  void main() {
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const maskFragment = /* glsl */ `
  uniform vec3 uIris; // centre (drawing-buffer px), radius px
  void main() {
    float d = length(gl_FragCoord.xy - uIris.xy);
    gl_FragDepth = d <= uIris.z ? 1.0 : 0.0;
    gl_FragColor = vec4(0.0);
  }
`;

const overlayFragment = /* glsl */ `
  uniform vec3 uIris;
  uniform vec4 uViewport;
  uniform vec4 uFinish;   // x vignette, y grain, z time, w dpr
  uniform vec2 uCurtain;  // x: 0..1 rise, y: s (for the edge's waves)
  uniform vec3 uCream;    // display-referred
  uniform vec3 uShade;    // display-referred, the night token

  float hash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  void main() {
    vec2 frag = gl_FragCoord.xy;
    vec2 uv = (frag - uViewport.xy) / uViewport.zw;
    float px = uFinish.w;
    vec4 outc = vec4(0.0);

    // ---- the lens rim, while the iris is opening
    float d = length(frag - uIris.xy);
    float inside = 1.0 - smoothstep(uIris.z - px, uIris.z + px * 0.5, d);
    float opening = step(uIris.z, length(uViewport.zw) * 1.2);
    if (opening > 0.5) {
      float band = uIris.z * 0.09 + 6.0 * px;
      float shadow = smoothstep(uIris.z - band, uIris.z, d) * inside * 0.55;
      float line = (1.0 - smoothstep(0.0, 1.6 * px, abs(d - uIris.z + 0.8 * px)));
      outc = vec4(uShade, shadow);
      outc = vec4(mix(outc.rgb, vec3(0.98), line), max(outc.a, line * 0.85));
    }

    // ---- vignette + grain inside the lens
    vec2 c = (uv - 0.5) * vec2(uViewport.z / uViewport.w, 1.0);
    float vig = smoothstep(0.5, 1.25, length(c)) * uFinish.x * inside;
    float n = hash(floor(frag / max(px, 1.0)) + fract(uFinish.z) * 97.0) - 0.5;
    float grain = abs(n) * 2.0 * uFinish.y * inside;
    vec3 grainCol = n > 0.0 ? vec3(1.0) : uShade;
    float a2 = vig + grain - vig * grain;
    vec3 c2 = a2 > 0.0 ? (uShade * vig + grainCol * grain * (1.0 - vig)) / a2 : vec3(0.0);
    outc = vec4(mix(c2, outc.rgb, outc.a), outc.a + a2 * (1.0 - outc.a));

    // ---- the page's background, rising with a liquid edge
    if (uCurtain.x > 0.0) {
      float x = uv.x;
      float s = uCurtain.y;
      float edge = uCurtain.x * 1.2 - 0.1
        + 0.018 * sin(x * 5.5 + s * 0.09) * (1.0 - uCurtain.x)
        + 0.009 * sin(x * 13.0 - s * 0.17) * (1.0 - uCurtain.x);
      float below = 1.0 - smoothstep(edge - 1.2 * px / uViewport.w, edge + 1.2 * px / uViewport.w, uv.y);
      // a soft shade just above the edge, and a deeper line on it
      float lip = exp(-max(uv.y - edge, 0.0) * uViewport.w / (28.0 * px)) * (1.0 - below) * 0.22 * (1.0 - uCurtain.x);
      float line = exp(-abs(uv.y - edge) * uViewport.w / (2.5 * px)) * below;
      vec3 cream = mix(uCream, vec3(0.922), line * 0.8);
      outc = vec4(mix(outc.rgb, uShade, lip), max(outc.a, lip));
      outc = vec4(mix(outc.rgb, cream, below), max(outc.a, below));
    }

    gl_FragColor = outc;
  }
`;

/** one triangle for both (never disposed: two tiny buffers, shared by every mount) */
const triangle = fullScreenTriangle();

/** drawn first: the lens as depth (and the View's viewport for the refraction samplers) */
export function Mask() {
  const meshRef = useRef<THREE.Mesh>(null);
  const covered = useRef(0);
  const mask = useMemo(
    () =>
      rawMaterial({
        name: "pour-mask",
        vertexShader,
        fragmentShader: maskFragment,
        uniforms: { uIris: drive.uIris },
        depthFunc: THREE.AlwaysDepth,
        depthWrite: true,
        colorWrite: false,
      }),
    [],
  );
  useEffect(() => () => mask.dispose(), [mask]);
  // (round 6) once the lens covers the screen the hero draws nothing, and the depth buffer is the page's
  // fresh one: the mask's full-screen depth write is pure cost. Skipped from the second covered frame on
  // (the hero hides its scene in the frame coversHero turns on, but one frame of margin costs nothing)
  useFrame(() => {
    covered.current = pourLink.coversHero ? covered.current + 1 : 0;
    if (meshRef.current) meshRef.current.visible = covered.current < 2;
  }, -0.5);
  return (
    <mesh
      ref={meshRef}
      geometry={triangle}
      material={mask}
      frustumCulled={false}
      renderOrder={-1000}
      onBeforeRender={captureViewport}
    />
  );
}

/** drawn last: the lens rim, the finish and the page's background rising */
export function Overlay() {
  const overlay = useMemo(
    () =>
      rawMaterial({
        name: "pour-overlay",
        vertexShader,
        fragmentShader: overlayFragment,
        uniforms: {
          uIris: drive.uIris,
          uViewport: shared.uViewport,
          uFinish: drive.uFinish,
          uCurtain: drive.uCurtain,
          uCream: { value: new THREE.Color(0xf7f7f7).convertLinearToSRGB() },
          uShade: { value: new THREE.Color(0x1c1c1c).convertLinearToSRGB() },
        },
        transparent: true,
        depthTest: false,
        depthWrite: false,
      }),
    [],
  );
  useEffect(() => () => overlay.dispose(), [overlay]);
  return <mesh geometry={triangle} material={overlay} frustumCulled={false} renderOrder={1000} />;
}
