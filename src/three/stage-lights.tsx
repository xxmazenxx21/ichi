import { ContactShadows } from "@react-three/drei";
import { useThree } from "@react-three/fiber";
import { useLayoutEffect } from "react";
import * as THREE from "three";

import { rig } from "./rig";

// Soft studio light for the page (CLAUDE.md §5): no HDR file, no
// network. A few cards of light — the same idea as drei's <Lightformer> — are
// baked once into a small prefiltered environment map: a big warm key from the
// upper front-left, a neutral fill, a rim strip behind for the edge, a
// round top light, and one thin bright strip in front that draws a clean line
// of light across the model. A poster render should use the same cards
// (stage-rig.json).
//
// Baked with three's own PMREMGenerator.fromScene rather than drei's
// <Environment>: same result (a cube rendered from the origin, then
// prefiltered), without the HDR/EXR/gain-map loaders <Environment> pulls into
// the chunk.
//
// The contact shadow is baked once too: the base never moves.

/** what the cards aim at: the middle of the model */
const CARD_TARGET = new THREE.Vector3(0, 1, 0);

function useLightCards(resolution: number) {
  const get = useThree((s) => s.get);

  useLayoutEffect(() => {
    // this View's own (portal) scene and the shared renderer
    const { gl, scene } = get();
    const { environment } = rig;
    const studio = new THREE.Scene();
    studio.background = new THREE.Color(environment.background);
    const disposables: Array<{ dispose(): void }> = [];
    for (const card of environment.cards) {
      // rect = a 1 × 1 card, circle = a disc of radius 0.5 (as drei's Lightformer); unlit, both faces
      const geometry = card.form === "rect" ? new THREE.PlaneGeometry(1, 1) : new THREE.CircleGeometry(0.5, 64);
      const material = new THREE.MeshBasicMaterial({
        color: new THREE.Color(card.color).multiplyScalar(card.intensity),
        side: THREE.DoubleSide,
        toneMapped: false,
      });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.fromArray(card.position);
      mesh.scale.set(card.scale[0], card.scale[1], 1);
      mesh.lookAt(CARD_TARGET);
      studio.add(mesh);
      disposables.push(geometry, material);
    }

    const pmrem = new THREE.PMREMGenerator(gl);
    const target = pmrem.fromScene(studio, 0, 0.1, 100, { size: resolution });
    pmrem.dispose();
    for (const d of disposables) d.dispose();

    scene.environment = target.texture;
    scene.environmentIntensity = environment.intensity;
    return () => {
      scene.environment = null;
      target.dispose();
    };
  }, [get, resolution]);
}

export function StageLights({ envResolution, shadowResolution }: { envResolution: number; shadowResolution: number }) {
  useLightCards(envResolution);
  const { contactShadow } = rig;
  return (
    <ContactShadows
      frames={1}
      position={contactShadow.position}
      scale={contactShadow.scale}
      far={contactShadow.far}
      blur={contactShadow.blur}
      opacity={contactShadow.opacity}
      color={contactShadow.color}
      resolution={shadowResolution}
    />
  );
}
