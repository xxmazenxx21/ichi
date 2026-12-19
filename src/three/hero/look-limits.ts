// How far the hero's model may turn toward the visitor, in degrees:
//   yaw    ±YAW_MAX about +Y
//   pitch  ±PITCH_MAX (+ = up)
// TODO(ichi): measure the real model's limits (what may touch or clip when it turns).

export const YAW_MAX = 35;
export const PITCH_MAX = 10;

const clamp = (v: number, max: number) => Math.min(max, Math.max(-max, v));

/** clamp a look (degrees) to the model's limits */
export function constrainLook(yawDeg: number, pitchDeg: number): [number, number] {
  return [clamp(yawDeg, YAW_MAX), clamp(pitchDeg, PITCH_MAX)];
}
