import { PerspectiveCamera } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useRef } from "react";
import * as THREE from "three";

import { heroCup } from "@/lib/stage";

import { orbitPosition, rig, type HeroLayout } from "../rig";
import { heroMotion, smooth } from "./motion";

// The hero camera.
//
// Framing: the canonical shot (stage-rig.json → framings) is defined for a
// BOX on the page — .hero-model, where the poster image sits. The camera keeps
// its fov for the box's height and centres the shot on the box, through a view
// offset: the frustum is the box's frustum, extended to the whole View. So the
// first 3D frame inside the box is exactly the poster (same camera, same
// numbers), at any screen size, and the model is never clipped by the box.
//
// Scroll (heroMotion.progress, 0 → 1): the camera orbits a little, the
// box widens to the whole screen, and the camera pushes in on the model's
// cup — the hand-off to the pour. Each layout has its own path.
//
// Every frame it also publishes where the cup is on screen (heroCup in
// src/lib/stage.ts): the pour's lens opens from exactly there.

type Path = {
  /** where the orbit ends, degrees */
  azimuth: number;
  elevation: number;
  /** camera → cup distance at the end of the push-in */
  distance: number;
};

const PATHS: Record<HeroLayout, Path> = {
  // phones: the box is already central; a tighter, steeper finish over the lid
  stack: { azimuth: 44, elevation: 14, distance: 2.8 },
  // wide screens: a longer arc as the box slides from the side to the centre
  split: { azimuth: 50, elevation: 13, distance: 3 },
};

type Rect = { x: number; y: number; w: number; h: number };

const target = new THREE.Vector3();
const start = new THREE.Vector3();
const cup = new THREE.Vector3();
const position = new THREE.Vector3();
const cupMiddle = new THREE.Vector3();
const projected = new THREE.Vector3();
const cupBounds = new THREE.Sphere();

export function HeroCamera({ view, box }: { view: HTMLElement; box: HTMLElement }) {
  const cameraRef = useRef<THREE.PerspectiveCamera>(null);
  const cupRef = useRef<THREE.Object3D | null>(null);
  const cupRadius = useRef(0);

  useFrame(({ scene }) => {
    const camera = cameraRef.current;
    if (!camera) return;

    const v = view.getBoundingClientRect();
    if (v.width === 0 || v.height === 0) return;
    const b = box.getBoundingClientRect();
    heroMotion.viewRect.left = v.left;
    heroMotion.viewRect.top = v.top;
    heroMotion.viewRect.width = v.width;
    heroMotion.viewRect.height = v.height;

    const layout: HeroLayout = heroMotion.split ? "split" : "stack";
    const framing = rig.framings[layout];
    const path = PATHS[layout];
    const p = heroMotion.calm ? 0 : heroMotion.progress;

    // ---- the framing box, relative to the View: the page's box → centred full height
    const widen = smooth(0.3, 0.9, p);
    const from: Rect = { x: b.left - v.left, y: b.top - v.top, w: b.width, h: b.height };
    const fullW = v.height * framing.aspect;
    const to: Rect = { x: (v.width - fullW) / 2, y: 0, w: fullW, h: v.height };
    const bx = from.x + (to.x - from.x) * widen;
    const by = from.y + (to.y - from.y) * widen;
    const bw = from.w + (to.w - from.w) * widen;
    const bh = from.h + (to.h - from.h) * widen;

    // ---- orbit + push-in
    const orbit = smooth(0, 0.85, p);
    const push = smooth(0.42, 1, p);
    if (!cupRef.current) cupRef.current = scene.getObjectByName("cup") ?? null;
    start.fromArray(framing.target);
    if (cupRef.current && push > 0) {
      cupRef.current.getWorldPosition(cup);
      target.lerpVectors(start, cup, push);
    } else {
      target.copy(start);
    }
    const azimuth = framing.azimuth + (path.azimuth - framing.azimuth) * orbit;
    const elevation = framing.elevation + (path.elevation - framing.elevation) * orbit;
    const distance = framing.distance + (path.distance - framing.distance) * push ** 1.3;
    orbitPosition(position, target, azimuth, elevation, distance);
    camera.position.copy(position);
    camera.lookAt(target);

    // ---- projection: the box's frustum, extended over the whole View
    // (aspect = the View's own, so drei's View never overrides it)
    camera.fov = framing.fov;
    camera.aspect = v.width / v.height;
    const fullHeight = bh;
    const fullWidth = bh * camera.aspect;
    camera.setViewOffset(fullWidth, fullHeight, fullWidth / 2 - (bx + bw / 2), -by, v.width, v.height);

    // ---- where the cup is on screen, for the pour's lens
    const cupObject = cupRef.current;
    if (cupObject) {
      if (!cupRadius.current) {
        new THREE.Box3().setFromObject(cupObject).getBoundingSphere(cupBounds);
        cupRadius.current = cupBounds.radius;
      }
      cupObject.getWorldPosition(cupMiddle);
      camera.updateMatrixWorld();
      projected.copy(cupMiddle).project(camera);
      heroCup.x = v.left + ((projected.x + 1) / 2) * v.width;
      heroCup.y = v.top + ((1 - projected.y) / 2) * v.height;
      const depth = camera.position.distanceTo(cupMiddle);
      heroCup.radius = (cupRadius.current * fullHeight) / (2 * depth * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
      heroCup.valid = true;
    }
  }, -1);

  return (
    <PerspectiveCamera
      ref={cameraRef}
      makeDefault
      manual
      fov={rig.framings.stack.fov}
      near={rig.camera.near}
      far={rig.camera.far}
    />
  );
}
