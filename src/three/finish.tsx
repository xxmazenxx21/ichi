import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";

// The gentle finish for mid/high tiers (cafe-motion §5): a soft paper
// vignette and a fine film grain.
//
// Why not an EffectComposer (postprocessing / @react-three/postprocessing) here: it renders the
// whole canvas into its own multisampled half-float targets — with drei Views
// that is a second full-screen render per frame (about 166 MB of buffers at
// 1440p, DPR 2) just to darken the corners — and on our transparent canvas
// (the background comes from the page, so the poster and the page match exactly)
// its vignette would only darken the model, never the page around it.
// Vignette and grain need no scene texture, so they are drawn the cheap way:
// one full-screen triangle, last in this View's own render, blended over what
// is there. The canvas keeps its native MSAA. (Effects that do need the
// scene texture — the lens's chromatic aberration on the high tier — are a
// job for the composer.)

const vertexShader = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = position.xy * 0.5 + 0.5;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

// colours are written as display (sRGB) values: a ShaderMaterial gets no output conversion
const fragmentShader = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  uniform vec2 uResolution;
  uniform float uTime;
  uniform float uVignette;
  uniform float uGrain;
  uniform vec3 uShade;

  float hash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  void main() {
    vec2 centered = (vUv - 0.5) * vec2(uResolution.x / uResolution.y, 1.0);
    float edge = smoothstep(0.55, 1.3, length(centered));
    float vignette = edge * uVignette;

    float n = hash(floor(gl_FragCoord.xy) + fract(uTime) * 97.0) - 0.5;
    float grain = abs(n) * 2.0 * uGrain;
    vec3 grainColor = n > 0.0 ? vec3(1.0) : uShade;

    float alpha = vignette + grain - vignette * grain;
    vec3 color = alpha > 0.0 ? (uShade * vignette + grainColor * grain * (1.0 - vignette)) / alpha : vec3(0.0);
    gl_FragColor = vec4(color, alpha);
  }
`;

/**
 * strength = 0 → 1 (it fades out as the camera pushes in, so the hand-off is clean).
 * `enabled` hides it rather than unmounting it: a runtime quality step down and back
 * up then costs nothing (no shader recompile mid-scroll).
 */
export function Finish({
  enabled,
  strength,
  animated,
}: {
  enabled: boolean;
  strength: () => number;
  animated: boolean;
}) {
  const materialRef = useRef<THREE.ShaderMaterial>(null);
  const geometry = useMemo(() => {
    // one triangle that covers the whole viewport
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    return g;
  }, []);
  const uniforms = useMemo(
    () => ({
      uResolution: { value: new THREE.Vector2(1, 1) },
      uTime: { value: 0 },
      uVignette: { value: 0 },
      uGrain: { value: 0 },
      // the night token, the page's deepest ink
      uShade: { value: new THREE.Color(0x1c1c1c).convertLinearToSRGB() },
    }),
    [],
  );

  useFrame(({ size, clock }) => {
    const material = materialRef.current;
    if (!material) return;
    const k = strength();
    material.uniforms.uResolution.value.set(size.width, size.height);
    material.uniforms.uVignette.value = 0.11 * k;
    material.uniforms.uGrain.value = 0.045 * k;
    if (animated) material.uniforms.uTime.value = clock.elapsedTime;
  });

  return (
    <mesh geometry={geometry} visible={enabled} frustumCulled={false} renderOrder={1000}>
      <shaderMaterial
        ref={materialRef}
        vertexShader={vertexShader}
        fragmentShader={fragmentShader}
        uniforms={uniforms}
        transparent
        depthTest={false}
        depthWrite={false}
      />
    </mesh>
  );
}
