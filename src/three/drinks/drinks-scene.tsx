import { PerspectiveCamera } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import * as THREE from "three";

import { recipeOf } from "@/data/drink-models";
import { featuredDrinks } from "@/data/menu";
import { AIM, beats, cupAt, DISTANCE, drinksView, ease, handOff, LEVEL, shotAt, type CupPlace, type DrinksShot } from "@/lib/drinks-plan";
import { cameraAt, CARROT, cupAway, giraffeView, mouthNow, MUZZLE, project, type GiraffeCamera } from "@/lib/giraffe-plan";
import { stage } from "@/lib/stage";
import { setCupReady, trade } from "@/lib/trade";

import { isLite } from "../files";
import { useLightCards } from "../light-cards";
import type { Quality } from "../quality";
import { loadDrops } from "./dew";
import { loadDrink, type DrinkRig } from "./drink";
import { muzzle } from "./materials";
import { loadStill } from "./still";

// 2 · the signature drinks: 一 二 三, written with a brush above three cups and turned into their drinks,
// all at the same time. A drei <View> of its own (stage.tsx) over the section's sticky stage, which overlaps
// the end of the giraffe: the first cup is drawn over the painting, in its mouth, and travels down from there.
// One scene, one camera, one pass: the plastic is not a transmission material (materials.ts).
// Everything is a pure function of drinksView (src/lib/drinks-plan.ts); only a slight sway has a clock.

const RAD = Math.PI / 180;
/** degrees above the table, held by the giraffe */
const HELD = 2;
/** in the giraffe's mouth: painting px per cm, and the cup's rim above the middle of the mouth (painting px) */
const HELD_SCALE = 25.5;
const HELD_RIM = 46;

/** a cup that was not ready when its scene began plays what it missed, up to the scroll, in this many seconds */
const CATCH_UP = 1.6;

const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * Draws one mesh into a single pixel of the canvas (the next frame clears it): three's first-use checks
 * and the buffer uploads happen here, not in the first frame of the scroll that shows the cup. Into the
 * canvas and not a render target, whose colour output would need another program.
 */
function warm(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, root: THREE.Object3D, mesh: THREE.Mesh) {
  const shown: [THREE.Object3D, boolean][] = [];
  const show = (object: THREE.Object3D, visible: boolean) => {
    shown.push([object, object.visible]);
    object.visible = visible;
  };
  root.traverse((object) => show(object, !(object instanceof THREE.Mesh) || object === mesh));
  for (const sibling of root.parent?.children ?? []) if (sibling !== root && !(sibling instanceof THREE.Light)) show(sibling, false);
  show(scene, true);
  const viewport = gl.getViewport(new THREE.Vector4());
  const scissor = gl.getScissor(new THREE.Vector4());
  const { autoClear } = gl;
  const scissorTest = gl.getScissorTest();
  const { frustumCulled } = mesh;
  mesh.frustumCulled = false;
  gl.autoClear = false;
  gl.setViewport(0, 0, 1, 1);
  gl.setScissor(0, 0, 1, 1);
  gl.setScissorTest(true);
  gl.render(scene, camera);
  gl.setViewport(viewport);
  gl.setScissor(scissor);
  gl.setScissorTest(scissorTest);
  gl.autoClear = autoClear;
  mesh.frustumCulled = frustumCulled;
  // last in, first out: an object noted twice gets its first state back
  for (const [object, visible] of shown.reverse()) object.visible = visible;
}

export default function DrinksScene({ quality }: { quality: Quality }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const cameraRef = useRef<THREE.PerspectiveCamera>(null);
  const rootRef = useRef<THREE.Group>(null);
  const rigsRef = useRef<(DrinkRig | null)[]>([]);
  const paintingRef = useRef<HTMLElement | null>(null);
  const camera2d = useRef<GiraffeCamera>({ x: 0, y: 0, zoom: 1, distance: 1, drift: 0 });
  const at = useRef({ x: 0, y: 0 });
  const shotRef = useRef<DrinksShot>({ x: 0, y: 0, scale: 1, elevation: LEVEL });
  const placesRef = useRef<CupPlace[]>(featuredDrinks.map(() => ({ x: 0, y: 0, z: 0, front: 0, facing: 0 })));
  useLightCards(quality.envResolution, 0.85);

  useEffect(() => {
    paintingRef.current = document.querySelector<HTMLElement>(".giraffe-stage");
  }, []);

  useFrame(({ scene: own, clock, gl: renderer }, delta) => {
    const camera = cameraRef.current;
    const { s, turn, size, onScreen } = drinksView;
    const rigs = rigsRef.current;
    own.visible = rigs.length > 0 && onScreen && s > handOff.trade.from;
    if (!camera || !size || !own.visible) return;

    const { w, h, fold } = size;
    const shot = shotAt(s, size, shotRef.current);
    const places = placesRef.current;
    places.forEach((place, i) => cupAt(i, s, turn, shot, size, place));

    const travel = ease(handOff.travel, s);
    muzzle.value.z = 0;
    // the carrot leaves on one side, the cup comes from the other (trade.ts)
    const away = cupAway(trade.s);
    if (travel < 1) {
      // the first cup is in the giraffe's mouth: the painting's own camera says where that is. The camera
      // looks at that cup alone, and at the middle of the three by the time it has landed in its place
      const [first] = places;
      const height = rigs[0]?.height ?? 12;
      cameraAt(giraffeView.s, 1, w, h, fold, camera2d.current);
      const px = project(camera2d.current, w, h, mouthNow.x, mouthNow.y - HELD_RIM, mouthNow.depth, at.current);
      const held = HELD_SCALE * px;
      shot.x = mix(at.current.x, shot.x, travel);
      shot.y = mix(at.current.y + (height - AIM) * held, shot.y, travel);
      shot.scale = held * (shot.scale / held) ** travel;
      shot.elevation = mix(HELD, shot.elevation, travel);
      first.x *= travel;
      first.y *= travel;
      first.z *= travel;
      // the muzzle covers the rim. The painting scrolls away natively: follow it, not the scrub
      const top = paintingRef.current?.getBoundingClientRect().top ?? 0;
      project(camera2d.current, w, h, mouthNow.x + MUZZLE.dx, mouthNow.y + MUZZLE.dy, mouthNow.depth, at.current);
      const dpr = renderer.getPixelRatio();
      muzzle.value.set(at.current.x * dpr, (h - at.current.y - top) * dpr, 1 / (MUZZLE.rx * px * dpr), 1 / (MUZZLE.ry * px * dpr));
    }

    places[0].x += away * ((w / 2) / shot.scale + 6);

    const elevation = shot.elevation * RAD;
    camera.position.set(0, AIM + Math.sin(elevation) * DISTANCE, Math.cos(elevation) * DISTANCE);
    camera.lookAt(0, AIM, 0);
    camera.fov = (2 * Math.atan(h / 2 / shot.scale / DISTANCE)) / RAD;
    camera.aspect = w / h;
    // a shifted lens puts the cups in their place without bending them
    camera.setViewOffset(w, h, w / 2 - shot.x, h / 2 - shot.y, w, h);

    const settled = size.wide ? 0 : ease(beats.settle, s);
    rigs.forEach((rig, i) => {
      if (!rig) return;
      const { x, y, z, front, facing } = places[i];
      const arrived = drinksView.arrived;
      if (s <= beats.enter.from) arrived[i] = 1;
      else if (arrived[i] < 1) arrived[i] = Math.min(1, arrived[i] + Math.min(delta, 0.05) / CATCH_UP);
      const own = arrived[i] < 1 ? mix(beats.enter.from, s, ease({ from: 0, to: 1 }, arrived[i])) : s;
      // the others are not there yet while the first one travels
      rig.root.visible = i === 0 ? away < 1 : own > beats.enter.from;
      rig.root.position.set(x, y, z);
      rig.order(places.filter((other) => other.z < z).length);
      rig.dim(settled * (1 - front));
      rig.pose(own, facing, clock.elapsedTime, delta);
    });
  }, -0.5);

  // the first cup is loaded, compiled and shown; the others follow one by one, in small steps
  useEffect(() => {
    let cancelled = false;
    const root = rootRef.current;
    const rigs: (DrinkRig | null)[] = [];
    // unhurried while the giraffe has the stage; at once if the visitor is already where the cup is due
    const rest = () => new Promise((resolve) => setTimeout(resolve, giraffeView.s > CARROT.from - 70 ? 0 : 60));
    const light = new THREE.DirectionalLight("#fff6ec", 1.1);
    light.position.set(-0.35, 0.3, 1);
    root?.add(light);

    const phoneOrLow = quality.phone || quality.level <= 1;
    // without the picture the cups are simply dry
    let drops: Promise<THREE.Texture | null> | null = null;
    const loadDew = () => (drops ??= loadDrops(phoneOrLow).catch(() => null));

    const add = async (i: number) => {
      const item = featuredDrinks[i];
      const { model } = item.featured;
      const rig = await loadDrink(item, {
        lite: isLite(model, quality),
        drops: recipeOf(model).cup === "clear" ? await loadDew() : null,
        runs: phoneOrLow ? 1 : 2,
        steam: quality.level >= 2,
      }).catch((error: unknown) => {
        console.warn(`[drinks] ${item.name}: the model failed, showing its picture:`, error);
        return loadStill(item);
      });
      const camera = cameraRef.current;
      if (cancelled || !root || !camera) return rig.dispose();
      rig.root.visible = true;
      rigs[i] = rig;
      await gl.compileAsync(rig.root, camera, scene);
      for (const texture of rig.textures) {
        if (cancelled) return;
        gl.initTexture(texture);
        await rest();
      }
      if (cancelled) return;
      root.add(rig.root);
      rig.root.visible = false;
      const meshes: THREE.Mesh[] = [];
      rig.root.traverse((object) => {
        if (object instanceof THREE.Mesh) meshes.push(object);
      });
      for (const mesh of meshes) {
        await rest();
        if (cancelled) return;
        warm(gl, scene, camera, rig.root, mesh);
      }
      drinksView.arrived[i] = 0;
      rigsRef.current = [...rigs];
      if (i === 0) setCupReady("model", true);
    };

    const run = async () => {
      await add(0);
      if (cancelled) return;
      for (let i = 1; i < featuredDrinks.length; i++) {
        await rest();
        if (cancelled) return;
        await add(i);
      }
      if (!cancelled) stage.setDrinks("live");
    };
    run().catch((error: unknown) => {
      if (cancelled) return;
      console.warn("[drinks] the 3D failed, showing the stills:", error);
      stage.setDrinks("failed");
    });
    return () => {
      cancelled = true;
      setCupReady("model", false);
      drinksView.arrived.fill(0);
      rigsRef.current = [];
      light.removeFromParent();
      for (const rig of rigs) rig?.dispose();
      void drops?.then((texture) => {
        (texture?.image as ImageBitmap | undefined)?.close();
        texture?.dispose();
      });
    };
  }, [gl, scene, quality]);

  return (
    <>
      <PerspectiveCamera ref={cameraRef} makeDefault manual near={60} far={240} />
      <group ref={rootRef} />
    </>
  );
}
