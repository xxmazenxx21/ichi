import rigJson from "./stage-rig.json";

// Typed access to stage-rig.json: the stage's exposure and its studio light.

export type Vec3 = [number, number, number];

export type LightCard = {
  name: string;
  form: "rect" | "circle";
  position: Vec3;
  scale: [number, number];
  color: string;
  intensity: number;
};

export const rig = rigJson as unknown as {
  exposure: number;
  environment: { background: string; cards: LightCard[] };
};
