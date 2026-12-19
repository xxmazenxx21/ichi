import { addAfterEffect, useFrame, useThree } from "@react-three/fiber";
import { Suspense, useEffect, useRef } from "react";

import { scrollState } from "@/lib/scroll-state";

import { Finish } from "../finish";
import { pourLink } from "../pour-link";
import { StageLights } from "../stage-lights";
import { HeroCamera } from "./hero-camera";
import { HeroModel } from "./hero-model";
import { attachLookInput } from "./look-input";
import { damp, heroMotion, smooth } from "./motion";

export type HeroSceneProps = {
  view: HTMLElement;
  box: HTMLElement;
  section: HTMLElement;
  /** the GLB, or null for the placeholder */
  model: string | null;
  envResolution: number;
  shadowResolution: number;
  finish: boolean;
  calm: boolean;
  split: boolean;
  onModelProgress: (fraction: number) => void;
  /** the first frame with the model in it has been drawn */
  onFirstFrame: () => void;
};

/**
 * 1 · hero — the 3D model. Lives in the hero's drei <View> (stage.tsx).
 * One writer, one reader: ScrollTrigger writes scrollState.hero (hero.tsx),
 * this reads it with damping and hands the camera and the model one progress.
 */
export function HeroScene(props: HeroSceneProps) {
  const { calm, split, section } = props;
  const invalidate = useThree((s) => s.invalidate);

  useEffect(() => {
    heroMotion.calm = calm;
    heroMotion.split = split;
    invalidate();
  }, [calm, split, invalidate]);

  // one input for everything that looks: the giraffe (the page's first scene) and the hero
  useEffect(() => {
    const giraffe = document.getElementById("giraffe");
    return attachLookInput({ surfaces: giraffe ? [giraffe, section] : [section], calm });
  }, [section, calm]);

  // reduced motion renders on demand: a frame whenever the visitor moves or scrolls
  useEffect(() => {
    if (!calm) return;
    const wake = () => {
      if (heroMotion.active) invalidate();
    };
    window.addEventListener("pointermove", wake, { passive: true });
    window.addEventListener("scroll", wake, { passive: true });
    return () => {
      window.removeEventListener("pointermove", wake);
      window.removeEventListener("scroll", wake);
    };
  }, [calm, invalidate]);

  // the finish eases in once the stage is live, so it never pops in as the poster fades
  const finishIn = useRef(0);
  // the 3D may wake after the iris with the visitor already scrolled: its first
  // frame must sit on the poster's pose (progress 0), then ease to the scroll
  // position while the poster fades — so the waking frame takes one 60 Hz
  // step, not the long gap since the warm-up frame under the intro
  const wasActive = useRef(false);

  useFrame((state, delta) => {
    // the pour's lens covers the whole screen: nothing of the hero would be seen
    state.scene.visible = !pourLink.coversHero;
    const waking = heroMotion.active && !wasActive.current;
    wasActive.current = heroMotion.active;
    const dt = waking ? 1 / 60 : Math.min(delta, 0.1);
    const target = calm ? 0 : scrollState.hero;
    heroMotion.progress = damp(heroMotion.progress, target, 7, dt);
    if (Math.abs(heroMotion.progress - target) < 1e-4) heroMotion.progress = target;
    if (heroMotion.active) finishIn.current = damp(finishIn.current, 1, 1.6, dt);
  }, -2);

  return (
    <>
      <HeroCamera view={props.view} box={props.box} />
      <Suspense fallback={null}>
        <StageLights envResolution={props.envResolution} shadowResolution={props.shadowResolution} />
        <HeroModel url={props.model} onProgress={props.onModelProgress} />
        <FirstFrame onDrawn={props.onFirstFrame} />
      </Suspense>
      <Finish
        enabled={props.finish}
        strength={() => finishIn.current * (1 - smooth(0.55, 0.95, heroMotion.progress))}
        animated={!calm}
      />
    </>
  );
}

/** mounts once the model is in (same Suspense boundary): reports after the next drawn frame */
function FirstFrame({ onDrawn }: { onDrawn: () => void }) {
  const invalidate = useThree((s) => s.invalidate);
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  // the hero is below the fold and drei skips what is off screen: compile now, not as it scrolls in
  useEffect(() => void gl.compileAsync(scene, camera).catch(() => undefined), [gl, scene, camera]);
  useEffect(() => {
    let done = false;
    const remove = addAfterEffect(() => {
      if (done) return;
      done = true;
      onDrawn();
    });
    invalidate();
    return () => remove();
  }, [invalidate, onDrawn]);
  return null;
}
