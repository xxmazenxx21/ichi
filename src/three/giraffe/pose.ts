import { giraffeView, popAt } from "@/lib/giraffe-plan";

import { look, LOOK_HOLD_MS } from "./look-input";
import { constrainLook, PITCH_MAX, YAW_MAX } from "./look-limits";

// What moves on its own clock, for both renderers (giraffe-scene.tsx, giraffe-dom.tsx):
// the look, inside the shared limits and then a good deal smaller (it is a painting),
// and an ear that twitches now and then. No three here: the DOM rig's chunk stays small.

/** share of the shared limits (±35° and ±10°) the painted head uses */
const YAW_SHARE = 0.3;
const PITCH_SHARE = 0.5;
const TWITCH = { degrees: 5, seconds: 0.55, every: [5, 11] } as const;
const RAD = Math.PI / 180;

/** frame-rate independent exponential approach (lambda ~ 1/s) */
const damp = (current: number, target: number, lambda: number, dt: number) => current + (target - current) * (1 - Math.exp(-lambda * dt));

export type GiraffePose = {
  /** radians; right and up are positive */
  yaw: number;
  pitch: number;
  /** radians, positive = away from the head */
  earLeft: number;
  earRight: number;
  /** 0 → 1 after the layers take over from the poster, so nothing jumps */
  awake: number;
};

export function createPose() {
  const pose: GiraffePose = { yaw: 0, pitch: 0, earLeft: 0, earRight: 0, awake: 0 };
  let clock = 0;
  let next = 2.5;
  let left = true;

  const step = (rawDt: number): GiraffePose => {
    const dt = Math.min(rawDt, 1 / 20);
    pose.awake = Math.min(1, pose.awake + dt / 1.2);
    const steering =
      look.source === "pointer" || ((look.source === "drag" || look.source === "tilt") && performance.now() - look.at < LOOK_HOLD_MS);
    const [yaw, pitch] = steering ? constrainLook(look.x * YAW_MAX, look.y * PITCH_MAX) : [0, 0];
    // flat on the wall it barely moves; popped out it really looks
    const room = (0.25 + 0.75 * popAt(giraffeView.s)) * pose.awake * RAD;
    pose.yaw = damp(pose.yaw, yaw * YAW_SHARE * room, 2.6, dt);
    pose.pitch = damp(pose.pitch, pitch * PITCH_SHARE * room, 2.6, dt);

    clock += dt;
    if (clock > next + TWITCH.seconds) {
      clock = 0;
      next = TWITCH.every[0] + Math.random() * (TWITCH.every[1] - TWITCH.every[0]);
      left = Math.random() < 0.5;
    }
    const t = (clock - next) / TWITCH.seconds;
    // out and back once, starting and ending still
    const twitch = t > 0 && t < 1 ? Math.sin(Math.PI * t) ** 2 * TWITCH.degrees * RAD : 0;
    pose.earLeft = left ? twitch : 0;
    pose.earRight = left ? 0 : twitch;
    return pose;
  };
  return { pose, step };
}

/** where each ear joins the head */
export const EAR_JOINT = { left: { x: 388, y: 520 }, right: { x: 690, y: 518 } } as const;
