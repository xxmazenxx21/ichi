import * as THREE from "three";

import { recipeOf } from "@/data/drink-models";
import type { FeaturedItem } from "@/data/menu";
import { ease, linear, type DrinkBlock } from "@/lib/drinks-plan";
import { kanjiStrokes } from "@/lib/kanji";

import { ModelLoader } from "../model-loader";
import { patch, plastic, shadowMaterial, type GrowUniforms, type WaveUniforms } from "./materials";
import { buildStroke, slabTarget, waveTarget, type StrokeUniforms } from "./strokes";

// One signature drink: its cup, its layers and the kanji strokes that become them. `pose` sets all of it
// from the scroll position alone. Units: centimetres, the cup stands on y = 0, its logo faces +z.

const MODELS = `${import.meta.env.BASE_URL}models`;
/** the wave's mustard (--color-mustard) */
const MUSTARD = "#e3a53a";
/** the share of a stroke's way in that is sliding; then its layer opens */
const SLIDE = 0.55;
/** how much of the way around the cup the wave's front part is (strokes.ts covers it, the rest follows) */
const FRONT = 0.43;

type Part = { mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>; group: THREE.Group };
type Layer = { grow: GrowUniforms; groups: THREE.Group[]; driver: number; settles: boolean };

export type DrinkRig = {
  root: THREE.Group;
  /** the cup's middle and the height the camera looks at from above */
  height: number;
  surface: number;
  textures: THREE.Texture[];
  pose: (s: number, offscreen: number, clock: number) => void;
  dispose: () => void;
};

/** plain centimetres: the files are metres, quantized, with a scale left on each part */
function toCentimetres(mesh: THREE.Mesh) {
  const { geometry } = mesh;
  for (const name of ["position", "normal"]) {
    const source = geometry.getAttribute(name);
    const plain = new Float32Array(source.count * 3);
    for (let i = 0; i < source.count; i++) {
      plain[i * 3] = source.getX(i);
      plain[i * 3 + 1] = source.getY(i);
      plain[i * 3 + 2] = source.getZ(i);
    }
    geometry.setAttribute(name, new THREE.BufferAttribute(plain, 3));
  }
  mesh.updateWorldMatrix(true, false);
  geometry.applyMatrix4(new THREE.Matrix4().makeScale(100, 100, 100).multiply(mesh.matrixWorld));
  geometry.computeBoundingSphere();
  mesh.removeFromParent();
  mesh.position.set(0, 0, 0);
  mesh.quaternion.identity();
  mesh.scale.setScalar(1);
}

async function loadMap(name: string, color: boolean, lite: boolean): Promise<THREE.Texture> {
  const response = await fetch(`${MODELS}/textures/${name}.webp`);
  if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
  const image = await createImageBitmap(await response.blob(), {
    colorSpaceConversion: "none",
    ...(lite ? { resizeWidth: 1024, resizeHeight: 512, resizeQuality: "high" } : null),
  });
  const texture = new THREE.Texture(image);
  texture.flipY = false;
  texture.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

export async function loadDrink(item: FeaturedItem, block: DrinkBlock, lite: boolean): Promise<DrinkRig> {
  const { kanji, model } = item.featured;
  const recipe = recipeOf(model);
  const paper = recipe.cup === "paper";
  const [gltf, base, mask] = await Promise.all([
    new ModelLoader().loadAsync(`${MODELS}/${recipe.file}${lite ? "-lite" : ""}.glb`),
    paper ? loadMap("cup-hot-wrap-base", true, lite) : null,
    paper ? loadMap("cup-hot-wave-mask", false, lite) : null,
  ]);

  const root = new THREE.Group();
  const cup = new THREE.Group();
  root.add(cup);
  const parts = new Map<string, Part>();
  const meshes: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>[] = [];
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((o) => {
    if (o instanceof THREE.Mesh) meshes.push(o);
  });
  const disposables: { dispose(): void }[] = [];
  for (const mesh of meshes) {
    toCentimetres(mesh);
    const group = new THREE.Group();
    group.add(mesh);
    cup.add(group);
    parts.set(mesh.name, { mesh, group });
    // layers grow in the shader, the cup turns: cheaper to draw than to test
    mesh.frustumCulled = false;
    disposables.push(mesh.geometry);
  }

  // --- the cup ---
  let wave: WaveUniforms | null = null;
  let lid: Part | undefined;
  const clear = paper ? null : { cup: plastic(lite), lid: plastic(lite) };
  if (paper && base && mask) {
    wave = { uBase: { value: base }, uMask: { value: mask }, uSweep: { value: 0 }, uMustard: { value: new THREE.Color(MUSTARD) } };
    const body = parts.get("cup_body");
    if (body) {
      // the file's own wrap already has its wave; ours arrives with the stroke
      body.mesh.material.map?.dispose();
      const { roughness } = body.mesh.material;
      body.mesh.material = patch(new THREE.MeshStandardMaterial({ roughness, map: base }), { clip: true, wave });
    }
    for (const [name, { mesh }] of parts) if (name !== "cup_body") mesh.material = patch(mesh.material.clone(), { clip: true });
  } else if (clear) {
    lid = parts.get("lid");
    const body = parts.get("cup_body");
    if (body) body.mesh.material = clear.cup;
    if (lid) lid.mesh.material = clear.lid;
    if (body) body.mesh.renderOrder = 2;
    if (lid) lid.mesh.renderOrder = 3;
  }

  // --- the strokes, and which layer each one becomes (bottom stroke, bottom layer) ---
  const strokes = kanjiStrokes[kanji];
  const n = strokes.length;
  const total = recipe.layers.length;
  const layerOfRank = (rank: number) =>
    total >= n ? recipe.layers.findIndex((_, k) => Math.floor((k * n) / total) === rank) : Math.floor((rank * total) / n);
  const rankOfLayer = (k: number) => (total >= n ? Math.floor((k * n) / total) : Math.ceil((k * n) / total));

  const layers: Layer[] = recipe.layers.map((layer, k) => {
    const grow: GrowUniforms = { uGrow: { value: 0 }, uAt: { value: layer.at }, uWhite: { value: 1 } };
    const groups: THREE.Group[] = [];
    for (const name of layer.parts) {
      const part = parts.get(name);
      if (!part) {
        console.warn(`[drinks] ${recipe.file} has no "${name}"`);
        continue;
      }
      part.mesh.material = patch(part.mesh.material.clone(), { grow });
      groups.push(part.group);
    }
    return { grow, groups, driver: n - 1 - rankOfLayer(k), settles: "settles" in layer && Boolean(layer.settles) };
  });

  const written = new THREE.Group();
  root.add(written);
  // one stroke over a paper cup is written above it; otherwise the character stands behind the cup's place
  const above = paper && n === 1;
  const center = new THREE.Vector3(0, above ? recipe.height + 2.5 : 6.5, above ? 5.2 : paper ? 5.4 : -5.6);
  const brushes: StrokeUniforms[] = strokes.map((stroke, i) => {
    const layer = paper ? null : recipe.layers[layerOfRank(n - 1 - i)];
    const { mesh, uniforms } = buildStroke({
      stroke,
      center,
      size: above ? 13 : 14.4,
      target: layer ? slabTarget(layer.at) : waveTarget(),
      color: layer ? layer.color : MUSTARD,
      lag: layer ? 0 : 0.6,
      seed: kanji * 7 + i * 3.1,
    });
    mesh.renderOrder = 1;
    written.add(mesh);
    disposables.push(mesh.geometry, mesh.material);
    return uniforms;
  });

  const shade = shadowMaterial();
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(13, 13).rotateX(-Math.PI / 2), shade);
  shadow.position.y = 0.01;
  shadow.renderOrder = -1;
  root.add(shadow);
  disposables.push(shadow.geometry, shade);

  const first = block.enter.from === block.enter.to;
  const last = block.leave.to - block.leave.from < 30;
  const turning = { from: block.join.to, to: block.leave.from };

  const pose = (s: number, offscreen: number, clock: number) => {
    const away = last ? 0 : ease(block.leave, s);
    const here = first ? 1 : ease(block.enter, s);
    cup.position.x = offscreen * (1 - here - away);
    cup.visible = here > 0 && away < 1;
    // it slides without spinning, then turns slowly: from the logo to its side
    const turned = ease(turning, s);
    cup.rotation.y = 0.5 * (1 - here) - 1.05 * turned + Math.sin(clock * 0.5) * 0.04 * ease(block.text, s) * (1 - away);
    shadow.position.x = cup.position.x;
    shadow.visible = cup.visible;

    written.visible = s >= block.draw.from && s < block.join.to;
    brushes.forEach((brush, i) => {
      const { draw, join } = block.strokes[i];
      const p = linear(join, s);
      const t = linear(draw, s);
      // the brush lands, crosses, lifts
      brush.uDraw.value = t * t * (3 - 2 * t);
      brush.uJoin.value = paper ? p : Math.min(1, p / SLIDE);
      brush.uOpacity.value = paper ? 1 - ease({ from: 0.94, to: 1 }, p) : 1 - ease({ from: SLIDE, to: SLIDE + 0.12 }, p);
    });

    if (wave) {
      const p = linear(block.join, s);
      wave.uSweep.value = FRONT * linear({ from: 0.62, to: 0.97 }, p) + (1 - FRONT) * ease(block.text, s);
    }
    for (const { grow, groups, driver, settles } of layers) {
      const p = linear(block.strokes[driver].join, s);
      const open = ease({ from: SLIDE - 0.05, to: 1 }, p);
      grow.uGrow.value = 0.035 + 0.965 * open;
      grow.uWhite.value = 1 - ease({ from: SLIDE - 0.05, to: 0.8 }, p);
      groups.forEach((group, k) => {
        // what is inside a layer (its ice) shows once the layer has room for it
        group.visible = k === 0 ? p > SLIDE - 0.05 : open > 0.86;
        // ice comes in a little high and sinks to where it floats
        if (settles) group.position.y = 0.55 * (1 - ease(block.text, s)) * open;
      });
    }

    if (lid && clear) {
      // it lifts off as the camera rises, and is back before the camera is
      const open = ease({ from: 0, to: 0.62 }, ease(block.rise, s) - ease(block.fall, s));
      lid.group.position.y = 5 * open;
      clear.lid.opacity = 1 - open;
      lid.group.visible = open < 0.995;
    }
  };

  return {
    root,
    height: recipe.height,
    surface: recipe.surface,
    textures: [base, mask].filter((t): t is THREE.Texture => t !== null),
    pose,
    dispose: () => {
      for (const { mesh } of parts.values()) mesh.material.dispose();
      for (const d of disposables) d.dispose();
      for (const t of [base, mask]) {
        (t?.image as ImageBitmap | undefined)?.close?.();
        t?.dispose();
      }
      root.removeFromParent();
    },
  };
}

/** the shadow belongs to a cup that stands: none while the giraffe holds it */
export function setShadow(rig: DrinkRig, strength: number) {
  const shadow = rig.root.children.find((c): c is THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> => c instanceof THREE.Mesh);
  if (shadow) shadow.material.uniforms.uOpacity.value = 0.6 * strength;
}
