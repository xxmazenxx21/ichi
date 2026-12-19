import { PerspectiveCamera } from "@react-three/drei";
import { addAfterEffect, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";

import { pourPlan, pourView } from "@/lib/pour-plan";
import { heroCup, stage } from "@/lib/stage";

import { pourLink } from "../pour-link";
import type { QualityLevel } from "../quality";
import { curtainAt, glassTurnAt, irisAt, lightsAt, shudderAt, span, STRIKES, sweepAt } from "./choreo";
import { streamTop, updateDrink } from "./drink";
import { applyCameraPose, cameraPoseAt, newCameraPose, topEdgeY, type Iris } from "./framing";
import { Glass } from "./glass";
import { Ice } from "./ice";
import { Liquid } from "./liquid";
import { Mask, Overlay } from "./overlay";
import { RefractionPass } from "./refraction";
import { createNoiseVolume } from "./noise3d";
import { bufferSize, drive, shared, targets, tier, viewBox } from "./shared";
import { STREAMS } from "./motion";
import { Stream } from "./stream";
import { Studio, StudioImage } from "./studio";
import { Words } from "./words";

// 2 · the pour, in real time: an iced drink built in a dark studio.
// Lives in its own drei <View> (stage.tsx, index 2) over the pour's sticky
// stage. Every object's state is a pure function of pourView.s (svh of scroll
// since the stage stuck, smoothed by the GSAP scrub in pour.tsx): no physics,
// no clock — scrolling back un-pours exactly. Choreography: choreo.ts and
// src/lib/pour-plan.ts.
//
// Pipeline per frame (mid/high): the camera moves (−1) → refraction.tsx draws
// the studio into a half-size target, then the studio's picture, the words and
// the liquid into the half-size refraction buffer (1.5) → the View draws the
// scene (2): the mask (only while the lens opens), the studio's picture, the
// words, the liquid, the ice and the glass sampling the buffer, the overlay
// last. Low: no targets; the studio is drawn directly.

export type PourSceneProps = {
  /** the element the View tracks (the pour's sticky stage) */
  view: HTMLElement;
  level: QualityLevel;
  /** vignette + grain (mid/high, and never with reduced motion) */
  finish: boolean;
};

/** dev only: `?still` draws without the vignette and grain (scripts/pour-stills-capture.js) */
const STILL_MODE = import.meta.env.DEV && new URLSearchParams(window.location.search).has("still");
/** dev only: `?cold` makes every pour shader new to the GPU's caches (QA: a first visit's compile time) */
const COLD = import.meta.env.DEV && new URLSearchParams(window.location.search).has("cold");

const sweep = { az: 0, k: 0 };
const shake = { x: 0, y: 0 };
/** three sets this on a program once checked (with debug.checkShaderErrors, the default); not in its types */
type Diagnosed = THREE.WebGLProgram & { diagnostics?: { runnable: boolean } };

const pose = newCameraPose();
const irisNow: Iris = { x: 0, y: 0, radius: 0, width: 1, height: 1 };
const irisEnd: Iris = { x: 0, y: 0, radius: 0, width: 1, height: 1 };
const drawingBuffer = new THREE.Vector2();
const bufferWant = new THREE.Vector2();
/** where the tier's blended switches are heading (pour-scene's effect sets them; the frame loop eases) */
const tierTarget = { refraction: 1, ca: 0 };
/** samples into the drink for the tier (the frame loop may take one fewer on landscape) */
const tierSteps = { value: 4 };
/** seconds for a tier change to blend while the pour is on screen */
const TIER_BLEND = 0.6;
const approach = (value: number, target: number, step: number) =>
  value < target ? Math.min(target, value + step) : Math.max(target, value - step);

export default function PourScene({ view, level, finish }: PourSceneProps) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const setDpr = useThree((s) => s.setDpr);
  const cameraRef = useRef<THREE.PerspectiveCamera>(null);
  const turnRef = useRef<THREE.Group>(null);

  const refraction = level >= 2;
  // decided once, at the tier the pour starts on: the buffer stays allocated and the 3D words stay for
  // the visit — a step down mid-pour blends the glass's look (below) instead of swapping words or
  // building anything (round 4: no visible hitch)
  const [buffered] = useState(refraction);
  const words3d = buffered;
  const atlasWidth = useMemo(() => (Math.min(window.innerWidth, 1600) * Math.min(2, window.devicePixelRatio) > 1100 ? 2048 : 1024), []);

  /** the pour draws this frame */
  const live = useRef(false);

  // the tier, as uniforms every material shares (shared.ts `tier`): a step down changes numbers, never programs
  const tierSet = useRef(false);
  useEffect(() => {
    tierTarget.refraction = refraction ? 1 : 0;
    tierTarget.ca = level >= 3 ? 0.06 : 0;
    tierSteps.value = level >= 3 ? 4 : level === 2 ? 3 : 2;
    if (!tierSet.current) {
      // the tier the pour starts on: no blend
      tierSet.current = true;
      tier.uHasRefraction.value = tierTarget.refraction;
      tier.uCA.value = tierTarget.ca;
    }
  }, [level, refraction]);

  // the View's box, measured ahead of the pour (on mount and on real resizes): the 3D words place
  // themselves for it in an ordinary frame of the hero, not in the dive's first frame (the frame loop
  // below keeps it exact while the pour draws)
  useEffect(() => {
    const measure = () => {
      const r = view.getBoundingClientRect();
      viewBox.width = r.width;
      viewBox.height = r.height;
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [view]);

  // the noise every pour shader samples (one small 3D texture, baked here once)
  const noise = useMemo(() => createNoiseVolume(), []);
  useEffect(() => {
    shared.uNoise.value = noise;
    return () => {
      shared.uNoise.value = null;
      noise.dispose();
    };
  }, [noise]);

  useEffect(() => {
    // dev only: the live numbers, for QA from the console or Playwright
    if (import.meta.env.DEV) (window as unknown as { __pour: unknown }).__pour = { drive, shared, tier, targets, pourView, heroCup, pourLink, gl, scene, setDpr };
    return () => {
      pourLink.coversHero = false;
    };
  }, [gl, scene, setDpr]);

  // ---- per frame: camera, lights, iris, curtain (before anything draws)
  useFrame((state, delta) => {
    const camera = cameraRef.current;
    if (!camera) return;
    const s = pourView.s;
    const curtain = curtainAt(s);
    const on = pourView.onScreen && s > 0.05 && curtain < 1;
    if (live.current && !on) {
      // (round 5) the frame the pour stops drawing: clear it away. drei's View draws with autoClear off and
      // a hidden scene issues no GL call, so the canvas was never presented again and its last frame stayed
      // on screen — usually the near-full curtain (unseen on the page's background), but a scroll that
      // outran the loop left the glass standing over the payoff. A View still shown (the hero)
      // redraws its box after this, in the same frame.
      state.gl.setScissorTest(false);
      state.gl.clear(true, true, false);
    }
    live.current = on;
    state.scene.visible = on;
    // a tier change: on screen the glass's two looks blend over ~0.6 s; off screen it just switches
    const step = on ? Math.min(delta, 0.1) / TIER_BLEND : 1;
    tier.uHasRefraction.value = approach(tier.uHasRefraction.value, buffered ? tierTarget.refraction : 0, step);
    tier.uCA.value = approach(tier.uCA.value, tierTarget.ca, step * 0.06);
    pourLink.coversHero = on && irisAt(s) >= 1;
    if (!on) return;
    // our shaders tone map themselves (glsl.ts OUTPUT), at the stage's exposure
    shared.uExposure.value = state.gl.toneMappingExposure;

    // the View's box on screen (the sticky stage, 100lvh)
    const r = view.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return;
    const aspect = r.width / r.height;
    // (round 6) landscape (desktop) high: 3 samples into the drink, not 4 — the same picture (pixel diff at
    // 1440: ≤ 24 levels on 0.03 % of pixels), a quarter less of the pour's heaviest shader on a laptop iGPU
    tier.uSteps.value = tierSteps.value === 4 && aspect > 1.05 ? 3 : tierSteps.value;
    viewBox.width = r.width;
    viewBox.height = r.height;

    // ---- the lens: from the hero's cup to the whole screen (View px; the camera's dive follows it)
    const iris = irisAt(s);
    const cx = (heroCup.valid ? heroCup.x : r.left + r.width / 2) - r.left;
    const cy = (heroCup.valid ? heroCup.y : r.top + r.height / 2) - r.top;
    const r0 = heroCup.valid ? heroCup.radius * 0.92 : 40;
    const far = Math.hypot(Math.max(cx, r.width - cx), Math.max(cy, r.height - cy)) + 4;
    irisNow.x = irisEnd.x = cx;
    irisNow.y = irisEnd.y = cy;
    irisNow.width = irisEnd.width = r.width;
    irisNow.height = irisEnd.height = r.height;
    irisNow.radius = r0 + (far - r0) * iris;
    irisEnd.radius = far;

    // ---- camera: the framing (framing.ts) — the whole glass in frame, a lens shift, a small slow life
    cameraPoseAt(s, aspect, heroCup.valid ? irisNow : null, heroCup.valid ? irisEnd : null, pose);
    shudderAt(s, STRIKES, shake);
    pose.position.x += shake.x;
    pose.position.y += shake.y;
    applyCameraPose(camera, pose, aspect);
    drive.uViewProj.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);

    // ---- the studio's lights
    const lights = lightsAt(s);
    shared.uLights.value.set(lights.key, lights.rim, lights.top, lights.ambient);
    sweepAt(s, sweep);
    shared.uSweep.value.set(sweep.az, sweep.k, 0.09, 0);
    shared.uSweepDir.value.set(Math.sin(sweep.az), 0.12, Math.cos(sweep.az)).normalize();
    shared.uSweepRight.value.set(-Math.cos(sweep.az), 0, Math.sin(sweep.az));
    shared.uSweepUp.value.crossVectors(shared.uSweepRight.value, shared.uSweepDir.value);
    drive.uGlow.value = lights.glow;
    drive.uS.value = s;
    const turn = glassTurnAt(s);
    if (turnRef.current) turnRef.current.rotation.y = turn;
    // where each stream leaves the top of the screen (it falls in from above it, on every screen)
    const ct = Math.cos(turn);
    const st = Math.sin(turn);
    for (const kind of ["milk", "espresso"] as const) {
      const [x, z] = STREAMS[kind].xz;
      streamTop[kind].value = topEdgeY(camera, x * ct + z * st, -x * st + z * ct) + 0.05;
    }
    // the drink: its surface, the ice it carries, where the streams land
    updateDrink(s);

    // the lens for the mask and the rim (drawing-buffer px, from the canvas's corner)
    gl.getDrawingBufferSize(drawingBuffer);
    const dpr = gl.getPixelRatio();
    // (the canvas is fixed at the top of the screen; R3F's size.top is not a screen position)
    const canvas = gl.domElement.getBoundingClientRect();
    const radius = iris >= 1 ? 1e5 : irisNow.radius;
    drive.uIris.value.set((cx + r.left - canvas.left) * dpr, drawingBuffer.y - (cy + r.top - canvas.top) * dpr, radius * dpr);

    // ---- the finish and the curtain
    const finishK = finish && !STILL_MODE ? span(s, 8, 40) * (1 - span(s, pourPlan.curtain.from - 20, pourPlan.curtain.from + 10)) : 0;
    const fin = drive.uFinish.value;
    fin.set(0.5 * finishK, 0.045 * finishK, (fin.z + 0.37) % 1, dpr);
    drive.uCurtain.value.set(curtain, s);
  }, -1);

  // ---- precompile in idle time: every program, for the screen and for the buffer
  useEffect(() => {
    const camera = cameraRef.current;
    if (!camera) return;
    let cancelled = false;
    let removeAfter: (() => void) | null = null;
    const run = async () => {
      const t0 = performance.now();
      if (COLD) {
        // dev only: a nonce in every pour shader, so no cache (Chrome's, ANGLE's) can serve it — a first visit's compile
        const nonce = `\n// cold ${Math.random().toString(36).slice(2)}\n`;
        scene.traverse((o) => {
          const m = (o as THREE.Mesh).material as THREE.ShaderMaterial | undefined;
          if (m?.isShaderMaterial && !m.userData.cold) {
            m.userData.cold = true;
            m.fragmentShader = nonce + m.fragmentShader;
            m.needsUpdate = true;
          }
        });
      }
      const known = new Set(gl.info.programs ?? []);
      try {
        // every pour shader is a RawShaderMaterial (glsl.ts): one program draws it to the screen and into
        // the refraction buffer, whatever the tier — so one compile each. They go to the driver in the
        // order the scroll needs them (KHR_parallel_shader_compile works through them on its own threads):
        // the dive (backdrop, mask, glass, words), then the ice, the milk, the streams.
        const order = ["pour-studio", "pour-mask", "pour-overlay", "pour-glass", "pour-words", "pour-ice", "pour-ice-drops", "pour-liquid", "pour-stream"];
        const rank = (o: THREE.Object3D) => {
          const name = ((o as THREE.Mesh).material as THREE.Material | undefined)?.name ?? "";
          const i = order.findIndex((n) => name.startsWith(n));
          return i < 0 ? order.length : i;
        };
        const meshes: THREE.Object3D[] = [];
        scene.traverse((o) => {
          if ((o as THREE.Mesh).isMesh) meshes.push(o);
        });
        meshes.sort((a, b) => rank(a) - rank(b));
        await Promise.all(meshes.map((o) => gl.compileAsync(o, camera, scene)));
        // three checks a program the first time it draws (info logs, link status: calls that wait on
        // the driver): run that now, one program at a time in idle time, not in the first frames of the
        // scroll — and a program that cannot run (a GPU that rejects a shader) sends the pour to its stills
        let broken = false;
        for (const program of [...(gl.info.programs ?? [])]) {
          if (known.has(program)) continue;
          program.getUniforms();
          if ((program as Diagnosed).diagnostics?.runnable === false) broken = true;
          await new Promise((resolve) => setTimeout(resolve, 0));
          if (cancelled) return;
        }
        if (broken) {
          stage.setPour("failed");
          return;
        }
        // (round 5) the uploads a first draw would otherwise do inside a frame of the scroll: compileAsync
        // builds programs but uploads nothing — at `live` none of the pour's textures were on the GPU, and
        // every mesh's buffers went up the first frame it drew (the dive's
        // first frames: 70–120 ms frames on a mid phone at 4× CPU). One upload per idle task.
        const rest = () => new Promise((resolve) => setTimeout(resolve, 0));
        const textures = new Set<THREE.Texture>();
        scene.traverse((o) => {
          const uniforms = ((o as THREE.Mesh).material as THREE.ShaderMaterial | undefined)?.uniforms;
          if (uniforms) for (const u of Object.values(uniforms)) if ((u.value as THREE.Texture | null)?.isTexture && !(u.value as THREE.Texture).isRenderTargetTexture) textures.add(u.value);
        });
        for (const texture of textures) {
          gl.initTexture(texture);
          await rest();
          if (cancelled) return;
        }
        for (const buffer of [targets.studio, targets.refraction]) {
          if (!buffer) continue;
          // at the size the passes will use (refraction.tsx), so their first frame does not reallocate them
          gl.getDrawingBufferSize(drawingBuffer);
          bufferSize(drawingBuffer, targets.scale, bufferWant);
          buffer.setSize(bufferWant.x, bufferWant.y);
          gl.initRenderTarget(buffer);
          await rest();
          if (cancelled) return;
        }
        // the buffers: one draw of everything (all shown, no culling) into a tiny target
        const shown: [THREE.Object3D, boolean, boolean][] = [];
        scene.traverse((o) => shown.push([o, o.visible, o.frustumCulled]));
        for (const [o] of shown) {
          o.visible = true;
          o.frustumCulled = false;
        }
        const tiny = new THREE.WebGLRenderTarget(4, 4);
        const previous = gl.getRenderTarget();
        const layers = camera.layers.mask;
        // every layer: the studio's own (mid/high) is drawn only by its pass
        camera.layers.enableAll();
        gl.setRenderTarget(tiny);
        gl.render(scene, camera);
        gl.setRenderTarget(previous);
        camera.layers.mask = layers;
        tiny.dispose();
        for (const [o, visible, culled] of shown) {
          o.visible = visible;
          o.frustumCulled = culled;
        }
        if (cancelled) return;
      } catch (error) {
        console.warn("[pour] precompile:", error);
      }
      if (cancelled) return;
      const ms = Math.round(performance.now() - t0);
      const box = gl.domElement.parentElement?.parentElement;
      if (box) box.dataset.pourCompileMs = String(ms);
      // live after the next frame the loop draws (the scene may still be hidden: nothing is lost)
      let done = false;
      removeAfter = addAfterEffect(() => {
        if (done) return;
        done = true;
        stage.setPour("live", words3d);
      });
    };
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
    const go = () => void run();
    const idle = typeof w.requestIdleCallback === "function";
    const id = idle ? w.requestIdleCallback!(go, { timeout: 1500 }) : window.setTimeout(go, 50);
    return () => {
      cancelled = true;
      removeAfter?.();
      if (idle) window.cancelIdleCallback(id);
      else window.clearTimeout(id);
    };
  }, [gl, scene, words3d]);

  return (
    <>
      <PerspectiveCamera ref={cameraRef} makeDefault manual fov={30} near={0.05} far={60} />
      <RefractionPass enabled={buffered} live={() => live.current} refract={() => tier.uHasRefraction.value > 0} />
      <Mask />
      <group>
        <Studio buffered={buffered} />
        {buffered ? <StudioImage /> : null}
        {words3d ? <Words atlasWidth={atlasWidth} /> : null}
      </group>
      {/* the glass and everything in it turn together */}
      <group ref={turnRef}>
        <Liquid />
        <Stream kind="milk" />
        <Stream kind="espresso" />
        <Ice />
        <Glass />
      </group>
      <Overlay />
    </>
  );
}
