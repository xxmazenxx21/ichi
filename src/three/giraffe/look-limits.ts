// How far a head may turn toward the visitor, in degrees (the painted one uses a share: pose.ts):
//   yaw    ±YAW_MAX about +Y
//   pitch  ±PITCH_MAX (+ = up)

export const YAW_MAX = 35;
export const PITCH_MAX = 10;

const clamp = (v: number, max: number) => Math.min(max, Math.max(-max, v));

/** clamp a look (degrees) to the limits */
export function constrainLook(yawDeg: number, pitchDeg: number): [number, number] {
  return [clamp(yawDeg, YAW_MAX), clamp(pitchDeg, PITCH_MAX)];
}
