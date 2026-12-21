import * as THREE from "three";

import { recipeOf } from "@/data/drink-models";
import type { FeaturedItem } from "@/data/menu";
import { beats, ease, KANJI, linear, strokeSpans } from "@/lib/drinks-plan";
import { kanjiStrokes } from "@/lib/kanji";
import { take } from "@/lib/preload";

import { mapsOf, mapUrl, modelUrl } from "../files";
import { ModelLoader } from "../model-loader";
import { createDew } from "./dew";
import { patch, plastic, shadowMaterial, type DimUniforms, type GrowUniforms, type WaveUniforms } from "./materials";
import { createSteam } from "./steam";
import { buildStroke, slabTarget, waveTarget, type StrokeUniforms } from "./strokes";

// One signature drink: its cup, its layers and the kanji strokes that become them. `pose` sets all of it
// from the scroll position alone. Units: centimetres, the cup stands on y = 0, its logo faces +z.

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
  height: number;
  textures: THREE.Texture[];
  /** @param facing radians about its own axis, from the ring */
  pose: (s: number, facing: number, clock: number, delta: number) => void;
  /** 0 → 1: how much less light it stands in */
  dim: (amount: number) => void;
  /** 0 = the furthest cup: what is see-through in it is drawn first */
  order: (rank: number) => void;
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
  const image = await createImageBitmap(await take(mapUrl(name)), {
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

export type DrinkOptions = {
  lite: boolean;
  /** the drops' picture, shared by the clear cups */
  drops: THREE.Texture | null;
  /** how many drops may slide at once */
  runs: number;
  steam: boolean;
};

export async function loadDrink(item: FeaturedItem, { lite, drops, runs, steam: steams }: DrinkOptions): Promise<DrinkRig> {
  const { kanji, model } = item.featured;
  const recipe = recipeOf(model);
  const paper = recipe.cup === "paper";
  const [wrap, waveMask] = mapsOf(model);
  const [gltf, base, mask] = await Promise.all([
    take(modelUrl(model, lite)).then(async (file) => new ModelLoader().parseAsync(await file.arrayBuffer(), "")),
    wrap ? loadMap(wrap, true, lite) : null,
    waveMask ? loadMap(waveMask, false, lite) : null,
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

  const dim: DimUniforms = { uDim: { value: 0 } };

  // --- the cup ---
  let wave: WaveUniforms | null = null;
  let lid: Part | undefined;
  let print: Part["mesh"] | undefined;
  const dew = drops ? createDew(drops, kanji % 2 === 1, runs) : null;
  const clear = paper ? null : { cup: plastic(lite, dim, dew?.uniforms ?? null), lid: plastic(lite, dim, null) };
  const steam = paper && steams ? createSteam() : null;
  if (steam) {
    root.add(steam.mesh);
    disposables.push(steam);
  }
  if (paper && base && mask) {
    wave = { uBase: { value: base }, uMask: { value: mask }, uSweep: { value: 0 }, uMustard: { value: new THREE.Color(MUSTARD) } };
    const body = parts.get("cup_body");
    if (body) {
      const { roughness } = body.mesh.material;
      body.mesh.material = patch(new THREE.MeshStandardMaterial({ roughness, map: base }), { dim, clip: true, wave });
    }
    for (const [name, { mesh }] of parts) {
      if (name === "cup_body") continue;
      mesh.material = patch(mesh.material.clone(), { dim, clip: true, gloss: name === "chocolate" ? 1.3 : undefined });
    }
  } else if (clear) {
    lid = parts.get("lid");
    const body = parts.get("cup_body");
    if (body) (body.mesh as THREE.Mesh).material = clear.cup;
    if (lid) (lid.mesh as THREE.Mesh).material = clear.lid;
    if (body) body.mesh.renderOrder = 2;
    if (lid) lid.mesh.renderOrder = 3;
    print = parts.get("print")?.mesh;
    if (print) {
      print.material = patch(print.material.clone(), { dim });
      print.material.transparent = true;
      print.renderOrder = 4;
    }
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
      part.mesh.material = patch(part.mesh.material.clone(), { dim, grow, ...(name === "ice" ? { gloss: 0.95 } : { liquid: true }) });
      groups.push(part.group);
    }
    return { grow, groups, driver: n - 1 - rankOfLayer(k), settles: "settles" in layer && Boolean(layer.settles) };
  });

  const written = new THREE.Group();
  root.add(written);
  // above the cup. What winds around a paper cup comes down in front of it
  const center = new THREE.Vector3(0, KANJI.middle, paper ? 5.2 : 0);
  const spans = strokeSpans(n);
  const brushes: StrokeUniforms[] = strokes.map((stroke, i) => {
    const layer = paper ? null : recipe.layers[layerOfRank(n - 1 - i)];
    const { mesh, uniforms } = buildStroke({
      stroke,
      center,
      size: KANJI.size,
      target: layer ? slabTarget(layer.at) : waveTarget(),
      color: layer ? layer.color : MUSTARD,
      lag: layer ? 0 : 0.22,
      over: layer !== null,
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

  const pose = (s: number, facing: number, clock: number, delta: number) => {
    // the paper cup came with the giraffe; the clear ones appear in their places, rising a little
    const here = paper ? 1 : ease(beats.enter, s);
    cup.visible = here > 0;
    cup.position.y = -2.2 * (1 - here);
    const risen = ease(beats.rise, s);
    cup.rotation.y = facing + Math.sin(clock * 0.5 + kanji * 2.1) * 0.05 * risen;

    // it stands on something until it rises, and again once it has settled
    const grounded = (paper ? ease(beats.enter, s) : here) * (1 - risen) + ease(beats.settle, s);
    shadow.visible = grounded > 0;
    shade.uniforms.uOpacity.value = 0.6 * grounded;

    written.visible = s >= beats.draw.from && s < beats.join.to;
    brushes.forEach((brush, i) => {
      const { draw, join } = spans[i];
      const p = linear(join, s);
      // the brush lands, crosses, lifts
      brush.uDraw.value = ease(draw, s);
      brush.uJoin.value = paper ? p : Math.min(1, p / SLIDE);
      brush.uOpacity.value = paper ? 1 - ease({ from: 0.94, to: 1 }, p) : 1 - ease({ from: SLIDE, to: SLIDE + 0.12 }, p);
    });

    if (wave) {
      const p = linear(beats.join, s);
      wave.uSweep.value = FRONT * linear({ from: 0.62, to: 0.97 }, p) + (1 - FRONT) * risen;
    }
    for (const { grow, groups, driver, settles } of layers) {
      const p = linear(spans[driver].join, s);
      const open = ease({ from: SLIDE - 0.05, to: 1 }, p);
      grow.uGrow.value = 0.035 + 0.965 * open;
      grow.uWhite.value = 1 - ease({ from: SLIDE - 0.05, to: 0.8 }, p);
      groups.forEach((group, k) => {
        // what is inside a layer (its ice) shows once the layer has room for it
        group.visible = k === 0 ? p > SLIDE - 0.05 : open > 0.86;
        // ice comes in a little high and sinks to where it floats
        if (settles) group.position.y = 0.55 * (1 - risen) * open;
      });
    }

    if (steam) {
      steam.uniforms.uTime.value = clock;
      steam.uniforms.uAmount.value = ease(beats.settle, s) * (1 - dim.uDim.value);
      steam.mesh.visible = steam.uniforms.uAmount.value > 0.01;
    }

    if (clear) {
      clear.cup.uniforms.uOpacity.value = here;
      if (dew) {
        // the drink is in and cold: the cup sweats. Drops only slide once it stands still
        dew.uniforms.uDew.value = ease({ from: beats.rise.from, to: beats.settle.from }, s);
        dew.step(delta, s >= beats.settle.to);
      }
      if (print) print.material.opacity = here;
      if (lid) {
        // it lifts off as the camera comes up, so one sees what is inside
        const open = ease({ from: 0, to: 0.7 }, linear(beats.settle, s));
        lid.group.position.y = 5 * open;
        clear.lid.uniforms.uOpacity.value = here * (1 - open);
        lid.group.visible = open < 0.995;
      }
    }
  };

  const drawn: { mesh: THREE.Mesh; order: number }[] = [];
  root.traverse((object) => {
    if (object instanceof THREE.Mesh && object !== shadow) drawn.push({ mesh: object, order: object.renderOrder });
  });
  let rank = 0;

  return {
    root,
    height: recipe.height,
    textures: [base, mask].filter((t): t is THREE.Texture => t !== null),
    pose,
    dim: (amount) => {
      dim.uDim.value = amount;
    },
    order: (next) => {
      if (next === rank) return;
      rank = next;
      for (const { mesh, order } of drawn) mesh.renderOrder = order + rank * 10;
    },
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
