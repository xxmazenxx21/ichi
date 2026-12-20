import { PerspectiveCamera } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import * as THREE from "three";

import { featuredDrinks } from "@/data/menu";
import { drinkBlocks, drinksView, ease, handOff } from "@/lib/drinks-plan";
import { cameraAt, carrotAt, giraffeView, mouthNow, MUZZLE, project, type GiraffeCamera } from "@/lib/giraffe-plan";
import { stage } from "@/lib/stage";

import { useLightCards } from "../light-cards";
import { loadDrink, setShadow, type DrinkRig } from "./drink";
import { muzzle } from "./materials";

// 2 · the signature drinks: 一 二 三, each written with a brush and turned into its drink. A drei <View>
// of its own (stage.tsx) over the section's sticky stage, which overlaps the end of the giraffe: the first
// cup is drawn over the painting, in its mouth, and travels down from there.
// Everything is a pure function of drinksView.s (src/lib/drinks-plan.ts); only a slight sway has a clock.

/** cm from the camera to the cup: the perspective is the same on every screen */
const DISTANCE = 56;
const RAD = Math.PI / 180;
/** degrees above the table: at rest, held by the giraffe, looking in */
const LEVEL = 7;
const HELD = 2;
const INSIDE = 60;
/** in the giraffe's mouth: painting px per cm, and the cup's rim above the middle of the mouth (painting px) */
const HELD_SCALE = 25.5;
const HELD_RIM = 46;

const mix = (a: number, b: number, t: number) => a + (b - a) * t;

type Sizes = {
  w: number;
  h: number;
  fold: number;
  /** the cup's box (.drinks-cup), from the stage's corner */
  box: { x: number; y: number; width: number; height: number };
};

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

export default function DrinksScene({ view, lite, envResolution }: { view: HTMLElement; lite: boolean; envResolution: number }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const cameraRef = useRef<THREE.PerspectiveCamera>(null);
  const rootRef = useRef<THREE.Group>(null);
  const rigsRef = useRef<(DrinkRig | null)[]>([]);
  const sizes = useRef<Sizes>({ w: 0, h: 0, fold: 0, box: { x: 0, y: 0, width: 0, height: 0 } });
  const paintingRef = useRef<HTMLElement | null>(null);
  const camera2d = useRef<GiraffeCamera>({ x: 0, y: 0, zoom: 1, distance: 1, drift: 0 });
  const at = useRef({ x: 0, y: 0 });
  useLightCards(envResolution, 0.85);

  useEffect(() => {
    const section = view.closest("section");
    const box = section?.querySelector<HTMLElement>(".drinks-cup");
    const fold = section?.querySelector<HTMLElement>(".drinks-fold");
    paintingRef.current = document.querySelector<HTMLElement>(".giraffe-stage");
    if (!box || !fold) return;
    const ro = new ResizeObserver(() => {
      const stageRect = view.getBoundingClientRect();
      const r = box.getBoundingClientRect();
      sizes.current = {
        w: stageRect.width,
        h: stageRect.height,
        fold: fold.clientHeight,
        box: { x: r.left - stageRect.left, y: r.top - stageRect.top, width: r.width, height: r.height },
      };
    });
    ro.observe(view);
    ro.observe(box);
    return () => ro.disconnect();
  }, [view]);

  useFrame(({ scene: own, clock, gl: renderer }) => {
    const camera = cameraRef.current;
    const { w, h, fold, box } = sizes.current;
    const s = drinksView.s;
    const rigs = rigsRef.current;
    own.visible = rigs.length > 0 && drinksView.onScreen && s > handOff.trade.from;
    if (!camera || !w || !own.visible) return;

    let current = 0;
    drinkBlocks.forEach((block, i) => {
      if (s >= block.draw.from) current = i;
    });
    const block = drinkBlocks[current];
    const look = ease(block.rise, s) - ease(block.fall, s);
    const { height, surface } = rigs[current] ?? { height: 12.7, surface: 11.4 };

    // where the cup stands: its box in the layout, wide enough for the kanji too
    let x = box.x + box.width / 2;
    let y = box.y + box.height / 2;
    let scale = Math.min(box.height / 13, box.width / 12.1);
    let elevation = LEVEL;
    let slide = 0;
    const travel = ease(handOff.travel, s);
    muzzle.value.z = 0;
    if (travel < 1) {
      // in the giraffe's mouth: the painting's own camera says where that is
      cameraAt(giraffeView.s, 1, w, h, fold, camera2d.current);
      const px = project(camera2d.current, w, h, mouthNow.x, mouthNow.y - HELD_RIM, mouthNow.depth, at.current);
      const held = { x: at.current.x, y: at.current.y + (height / 2) * HELD_SCALE * px, scale: HELD_SCALE * px };
      // the carrot leaves on one side, the cup comes from the other, at the same pace
      slide = (1 + carrotAt(giraffeView.s).x / 1050) * (w / 2 / held.scale + 6);
      x = mix(held.x, x, travel);
      y = mix(held.y, y, travel);
      scale = held.scale * (scale / held.scale) ** travel;
      elevation = mix(HELD, LEVEL, travel);
      // the muzzle covers the rim. The painting scrolls away natively: follow it, not the scrub
      const top = paintingRef.current?.getBoundingClientRect().top ?? 0;
      project(camera2d.current, w, h, mouthNow.x + MUZZLE.dx, mouthNow.y + MUZZLE.dy, mouthNow.depth, at.current);
      const dpr = renderer.getPixelRatio();
      muzzle.value.set(at.current.x * dpr, (h - at.current.y - top) * dpr, 1 / (MUZZLE.rx * px * dpr), 1 / (MUZZLE.ry * px * dpr));
    }

    elevation = mix(elevation, INSIDE, look);
    scale *= 1 + 0.1 * look;
    const aim = mix(height / 2, surface - 0.6, look);
    camera.position.set(0, aim + Math.sin(elevation * RAD) * DISTANCE, Math.cos(elevation * RAD) * DISTANCE);
    camera.lookAt(0, aim, 0);
    camera.fov = (2 * Math.atan(h / 2 / scale / DISTANCE)) / RAD;
    camera.aspect = w / h;
    // a shifted lens puts the cup in its place without bending it
    camera.setViewOffset(w, h, w / 2 - x, h / 2 - y, w, h);

    const offscreen = (w / 2 + Math.abs(x - w / 2)) / scale + 7;
    rigs.forEach((rig, i) => {
      if (!rig) return;
      rig.root.visible = i === current;
      if (i !== current) return;
      rig.pose(s, offscreen, clock.elapsedTime);
      rig.root.position.x = slide;
      setShadow(rig, (i === 0 ? ease({ from: 0.8, to: 1 }, travel) : 1) * (1 - 0.5 * look));
    });
  }, -0.5);

  // the first cup is loaded, compiled and shown; the others follow one by one, in small steps
  useEffect(() => {
    let cancelled = false;
    const root = rootRef.current;
    const rigs: (DrinkRig | null)[] = [];
    const rest = () => new Promise((resolve) => setTimeout(resolve, 60));
    const light = new THREE.DirectionalLight("#fff6ec", 1.1);
    light.position.set(-0.35, 0.3, 1);
    root?.add(light);

    const add = async (i: number) => {
      const rig = await loadDrink(featuredDrinks[i], drinkBlocks[i], lite);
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
      rigsRef.current = [...rigs];
    };

    const run = async () => {
      await add(0);
      if (cancelled) return;
      stage.setDrinks("live");
      for (let i = 1; i < featuredDrinks.length; i++) {
        await rest();
        if (cancelled) return;
        await add(i);
      }
    };
    run().catch((error: unknown) => {
      if (cancelled) return;
      console.warn("[drinks] the 3D failed, showing the stills:", error);
      stage.setDrinks("failed");
    });
    return () => {
      cancelled = true;
      rigsRef.current = [];
      light.removeFromParent();
      for (const rig of rigs) rig?.dispose();
    };
  }, [gl, scene, lite]);

  return (
    <>
      <PerspectiveCamera ref={cameraRef} makeDefault manual near={8} far={160} />
      <group ref={rootRef} />
    </>
  );
}
