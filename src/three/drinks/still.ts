import * as THREE from "three";

import { recipeOf } from "@/data/drink-models";
import type { FeaturedItem } from "@/data/menu";
import { AIM, beats, ease } from "@/lib/drinks-plan";
import { take } from "@/lib/preload";

import { stillUrl } from "../files";
import type { DrinkRig } from "./drink";
import { muzzle } from "./materials";

// A cup whose model did not load: its picture (scripts/drink-stills.mjs), standing in the scene in the
// cup's place. Same rig, same choreography, without the brush strokes: the drink is simply there.

/** what a still shows: 14.6 cm of height around the middle of the cup, 4:5 (drink-stills-capture.js) */
const HEIGHT = 14.6;

export async function loadStill(item: FeaturedItem): Promise<DrinkRig> {
  const { model } = item.featured;
  const { cup, height } = recipeOf(model);
  const image = await createImageBitmap(await take(stillUrl(model)), { premultiplyAlpha: "premultiply", colorSpaceConversion: "none" });
  const texture = new THREE.Texture(image);
  texture.flipY = false;
  texture.needsUpdate = true;
  const uniforms = { uMap: { value: texture }, uOpacity: { value: 1 }, uDim: { value: 0 }, uMuzzle: muzzle };
  const material = new THREE.ShaderMaterial({
    name: "drinks-still",
    uniforms,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = vec2(uv.x, 1.0 - uv.y);
        // always facing the camera, about the middle of the cup
        vec4 middle = modelViewMatrix * vec4(0.0, ${AIM.toFixed(2)}, 0.0, 1.0);
        gl_Position = projectionMatrix * (middle + vec4(position.xy, 0.0, 0.0));
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap; uniform float uOpacity; uniform float uDim; uniform vec4 uMuzzle;
      varying vec2 vUv;
      void main() {
        if (uMuzzle.z > 0.0 && length((gl_FragCoord.xy - uMuzzle.xy) * uMuzzle.zw) < 1.0) discard;
        vec4 c = texture2D(uMap, vUv) * uOpacity;
        gl_FragColor = vec4(c.rgb * mix(vec3(1.0), vec3(0.72, 0.66, 0.64), uDim), c.a);
      }`,
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
    toneMapped: false,
  });
  const geometry = new THREE.PlaneGeometry(HEIGHT * 0.8, HEIGHT);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  const root = new THREE.Group();
  root.add(mesh);
  return {
    root,
    height,
    textures: [texture],
    pose: (s) => {
      uniforms.uOpacity.value = cup === "paper" ? 1 : ease(beats.enter, s);
    },
    dim: (amount) => {
      uniforms.uDim.value = amount;
    },
    order: (rank) => {
      mesh.renderOrder = rank * 10;
    },
    dispose: () => {
      image.close();
      texture.dispose();
      geometry.dispose();
      material.dispose();
      root.removeFromParent();
    },
  };
}
