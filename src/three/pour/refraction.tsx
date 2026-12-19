import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";

import { bufferSize, REFRACT_LAYER, shared, STUDIO_LAYER, studioMap, targets } from "./shared";

// The pour's two passes before its View draws (mid/high):
//
// 1. the studio: the sweep, its light, the floor's shadow, caustic and
//    lacquer — a smooth picture — into a half-size half-float target, once a
//    frame (round 6: it used to be shaded twice, at full size on screen and
//    again into the buffer; on a laptop's iGPU that was a quarter of the
//    pour's GPU time). studio.tsx `StudioImage` lays it on screen.
// 2. the refraction buffer: what the glass and the ice see through
//    themselves — the studio's picture, the words, the liquid, the streams
//    (layer 1) — into a target of the same size, with the same camera. The
//    glass and the ice sample it, bent by their normals: one shared buffer for
//    every transparent piece, where drei's MeshTransmissionMaterial would
//    render the whole scene once more per material (seven times here).

const size = new THREE.Vector2();
const want = new THREE.Vector2();

function halfFloatTarget(depthBuffer: boolean) {
  return new THREE.WebGLRenderTarget(2, 2, {
    type: THREE.HalfFloatType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    generateMipmaps: false,
    depthBuffer,
  });
}

function drawInto(gl: THREE.WebGLRenderer, scene: THREE.Object3D, camera: THREE.Camera, target: THREE.WebGLRenderTarget, layer: number) {
  camera.layers.set(layer);
  gl.setRenderTarget(target);
  gl.clear(true, target.depthBuffer, false);
  gl.render(scene, camera);
}

/**
 * `live()`: the pour draws this frame; `refract()`: the glass and the ice use
 * the buffer (a tier step-down blends it out, then its pass stops — the
 * studio's goes on). Priority 1.5: after the hero's View (1), before the
 * pour's (2) — the camera has already moved (−1).
 */
export function RefractionPass({ enabled, live, refract }: { enabled: boolean; live: () => boolean; refract: () => boolean }) {
  const pair = useMemo(() => (enabled ? { refraction: halfFloatTarget(true), studio: halfFloatTarget(false) } : null), [enabled]);
  useEffect(() => {
    shared.uRefraction.value = pair ? pair.refraction.texture : null;
    studioMap.value = pair ? pair.studio.texture : null;
    targets.refraction = pair?.refraction ?? null;
    targets.studio = pair?.studio ?? null;
    return () => {
      pair?.refraction.dispose();
      pair?.studio.dispose();
      shared.uRefraction.value = null;
      studioMap.value = null;
      targets.refraction = null;
      targets.studio = null;
    };
  }, [pair]);

  useFrame(({ gl, scene, camera }) => {
    if (!pair || !live()) return;
    bufferSize(gl.getDrawingBufferSize(size), targets.scale, want);
    for (const target of [pair.studio, pair.refraction]) {
      if (target.width !== want.x || target.height !== want.y) target.setSize(want.x, want.y);
    }

    const previous = gl.getRenderTarget();
    const autoClear = gl.autoClear;
    const mask = camera.layers.mask;
    shared.uScreen.value = 0;
    gl.setScissorTest(false);
    gl.autoClear = false;
    gl.setClearColor(0x000000, 0);
    drawInto(gl, scene, camera, pair.studio, STUDIO_LAYER);
    if (refract()) drawInto(gl, scene, camera, pair.refraction, REFRACT_LAYER);
    gl.setRenderTarget(previous);
    gl.autoClear = autoClear;
    camera.layers.mask = mask;
    shared.uScreen.value = 1;
  }, 1.5);
  return null;
}
