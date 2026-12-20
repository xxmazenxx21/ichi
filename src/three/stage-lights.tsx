import { ContactShadows } from "@react-three/drei";

import { useLightCards } from "./light-cards";
import { rig } from "./rig";

// The hero's light: the shared light cards (light-cards.ts) and a contact shadow,
// baked once because the model's base never moves.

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
