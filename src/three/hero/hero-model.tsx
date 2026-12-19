import { useFrame, useLoader } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type ReactNode } from "react";
import * as THREE from "three";

import { ModelLoader } from "../model-loader";
import { look, LOOK_HOLD_MS } from "./look-input";
import { constrainLook, PITCH_MAX, YAW_MAX } from "./look-limits";
import { damp, heroMotion } from "./motion";

// The hero's 3D model (CLAUDE.md §6, cafe-motion §8). A plain cylinder in ichi maroon (--color-maroon)
// until the client's model exists; with a GLB in src/three/quality.ts (MODEL)
// the same component loads and moves that instead.
// Slow, smooth, eased; never frantic: it only turns a little toward the visitor.
//
// The camera pushes in on the object named "cup" and the pour's lens opens
// from it (hero-camera.tsx): a real model needs a node with that name.

const DEG = Math.PI / 180;
/** the model's middle on screen, for the pointer look-at (scene units) */
const MIDDLE_Y = 1;
const middle = new THREE.Vector3();

export type HeroModelProps = {
  /** null: the placeholder cylinder */
  url: string | null;
  /** 0 → 1 bytes of the model (reported to boot-progress) */
  onProgress?: (fraction: number) => void;
};

export function HeroModel({ url, onProgress }: HeroModelProps) {
  return <LookAt>{url ? <GltfModel url={url} onProgress={onProgress} /> : <PlaceholderModel />}</LookAt>;
}

// TODO(ichi): replace the cylinder with the client's model (a GLB in public/assets/models, see cafe-media §6)
function PlaceholderModel() {
  const geometry = useMemo(() => new THREE.CylinderGeometry(0.56, 0.42, 1.5, 64), []);
  const material = useMemo(() => new THREE.MeshStandardMaterial({ color: 0x8e3f30, roughness: 0.55 }), []);
  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );
  return <mesh name="cup" geometry={geometry} material={material} position={[0, 0.75, 0]} />;
}

function GltfModel({ url, onProgress }: { url: string; onProgress?: (fraction: number) => void }) {
  // takes the bytes prepare.ts already started downloading (one download, no waterfall)
  const gltf = useLoader(ModelLoader, url, undefined, (event) => {
    if (event.total > 0) onProgress?.(event.loaded / event.total);
  });
  return <primitive object={gltf.scene} />;
}

/** turns its children a little toward the pointer, the drag or the tilt (look-input.ts), damped */
function LookAt({ children }: { children: ReactNode }) {
  const groupRef = useRef<THREE.Group>(null);
  const pose = useRef({ yaw: 0, pitch: 0 });

  useFrame(({ camera, invalidate }, rawDelta) => {
    const group = groupRef.current;
    if (!group) return;
    const s = pose.current;
    const dt = Math.min(rawDelta, 1 / 20); // a long pause must not fling it
    const calm = heroMotion.calm;

    const steering =
      look.source === "pointer" ||
      ((look.source === "drag" || look.source === "tilt") && performance.now() - look.at < LOOK_HOLD_MS);
    const range = calm ? 0.6 : 1; // reduced motion: same idea, smaller and slower
    const [yawT, pitchT] = steering
      ? constrainLook(look.x * YAW_MAX * range, look.y * PITCH_MAX * range)
      : [0, 0];
    const lambda = calm ? 1.4 : 2.4;
    s.yaw = damp(s.yaw, yawT, lambda, dt);
    s.pitch = damp(s.pitch, pitchT, lambda, dt);
    // reduced motion renders on demand: keep drawing only while it is still easing
    if (calm && heroMotion.active && (Math.abs(s.yaw - yawT) > 0.05 || Math.abs(s.pitch - pitchT) > 0.05)) {
      invalidate();
    }
    // TODO(ichi): the model's own idle and scroll motion (read heroMotion.progress here)
    group.rotation.set(-s.pitch * DEG, s.yaw * DEG, 0);

    const view = heroMotion.viewRect;
    if (view.width > 0) {
      middle.set(0, MIDDLE_Y, 0).project(camera);
      heroMotion.modelScreen.x = view.left + ((middle.x + 1) / 2) * view.width;
      heroMotion.modelScreen.y = view.top + ((1 - middle.y) / 2) * view.height;
      heroMotion.modelScreen.valid = true;
    }
  });

  return <group ref={groupRef}>{children}</group>;
}
