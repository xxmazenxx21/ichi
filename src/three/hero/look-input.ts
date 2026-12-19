import { getTiltPermission, subscribeTiltPermission } from "@/lib/device-tilt";
import { lookFrom } from "@/lib/look-from";

import { heroMotion } from "./motion";

// Where the hero's model should turn (CLAUDE.md §8, cafe-motion §7), as a direction
// on screen: x right, y up, both −1 → 1. The model turns that into yaw/pitch
// within its limits (hero-model.tsx). One writer per source, read every frame.
//
//   pointer  desktop: the mouse, measured from the model's place on screen
//   tilt     phones with motion permission: how the phone is held, relative
//            to a neutral that slowly follows the visitor's grip
//   drag     touch without tilt (or on top of it): a horizontal drag on the
//            hero turns the model; vertical swipes still scroll (pan-y)
//
// When nothing steers it for a while it drifts back to its own pose.

export type LookSource = "none" | "pointer" | "drag" | "tilt";

export const look = {
  x: 0,
  y: 0,
  source: "none" as LookSource,
  /** performance.now() of the last input */
  at: 0,
};

/** a drag or a tilt is held this long after it stops, then it eases back */
export const LOOK_HOLD_MS = 2500;

const clamp1 = (v: number) => Math.max(-1, Math.min(1, v));
const SOFT_K = 1.25;
/** soft saturation: linear near the centre, easing into the limits; |v| = 1 (a screen edge) is the full turn */
const soft = (v: number) => clamp1(Math.tanh(v * SOFT_K) / Math.tanh(SOFT_K));

function set(source: LookSource, x: number, y: number) {
  look.source = source;
  look.x = clamp1(x);
  look.y = clamp1(y);
  look.at = performance.now();
}

type Options = {
  /** the giraffe and the hero: drag surfaces (CSS gives them touch-action: pan-y) */
  surfaces: readonly HTMLElement[];
  /** reduced motion: no tilt-follow (cafe-motion §10) */
  calm: boolean;
};

export function attachLookInput({ surfaces, calm }: Options): () => void {
  const cleanups: Array<() => void> = [];
  const on = <K extends keyof WindowEventMap>(
    target: Window | HTMLElement,
    type: K,
    handler: (event: WindowEventMap[K]) => void,
    options?: AddEventListenerOptions,
  ) => {
    target.addEventListener(type, handler as EventListener, options);
    cleanups.push(() => target.removeEventListener(type, handler as EventListener, options));
  };

  // ---- pointer (mouse, pen) ------------------------------------------------
  let dragging: { id: number; startX: number; fromX: number } | null = null;

  on(
    window,
    "pointermove",
    (event) => {
      if (event.pointerType === "touch") {
        if (!dragging || event.pointerId !== dragging.id) return;
        const dx = (event.clientX - dragging.startX) / (window.innerWidth * 0.45);
        set("drag", dragging.fromX + dx, look.source === "drag" ? look.y : 0);
        return;
      }
      if (dragging) return;
      const head = lookFrom.valid ? lookFrom : heroMotion.modelScreen;
      const w = window.innerWidth;
      const h = window.innerHeight;
      const hx = head.valid ? Math.min(w - 1, Math.max(1, head.x)) : w / 2;
      const hy = head.valid ? Math.min(h - 1, Math.max(1, head.y)) : h / 2;
      // measured against the room on that side of the model, so every screen edge is reachable
      const dx = event.clientX - hx;
      const dy = hy - event.clientY;
      const x = dx / (dx >= 0 ? w - hx : hx);
      const y = dy / (dy >= 0 ? hy : h - hy);
      set("pointer", soft(x), soft(y));
    },
    { passive: true },
  );

  // the mouse left the window: it stops following
  const onLeave = (event: MouseEvent) => {
    if (!event.relatedTarget && look.source === "pointer") look.source = "none";
  };
  document.addEventListener("mouseout", onLeave);
  cleanups.push(() => document.removeEventListener("mouseout", onLeave));

  // ---- drag (touch) ---------------------------------------------------------
  const startDrag = (event: PointerEvent) => {
    if (event.pointerType !== "touch" || !event.isPrimary) return;
    dragging = { id: event.pointerId, startX: event.clientX, fromX: look.source === "none" ? 0 : look.x };
  };
  for (const surface of surfaces) on(surface, "pointerdown", startDrag, { passive: true });
  const endDrag = (event: PointerEvent) => {
    if (dragging && event.pointerId === dragging.id) dragging = null;
  };
  // pointercancel: the browser took the gesture over as a vertical scroll
  on(window, "pointerup", endDrag, { passive: true });
  on(window, "pointercancel", endDrag, { passive: true });

  // ---- device tilt ----------------------------------------------------------
  let detachTilt: (() => void) | null = null;
  const syncTilt = () => {
    const wanted = !calm && getTiltPermission() === "granted";
    if (wanted && !detachTilt) detachTilt = attachTilt(() => dragging !== null);
    if (!wanted && detachTilt) {
      detachTilt();
      detachTilt = null;
    }
  };
  syncTilt();
  cleanups.push(subscribeTiltPermission(syncTilt));
  cleanups.push(() => detachTilt?.());

  return () => {
    for (const cleanup of cleanups.splice(0)) cleanup();
    look.source = "none";
  };
}

/**
 * Follows the phone's tilt. Only events with real angles count (some Android
 * devices fire deviceorientation with nulls and have no gyroscope) — without
 * them nothing is written and drag stays the way to steer.
 */
function attachTilt(isDragging: () => boolean): () => void {
  let neutral: { beta: number; gamma: number } | null = null;
  let last = 0;

  const onOrientation = (event: DeviceOrientationEvent) => {
    if (event.beta == null || event.gamma == null || isDragging()) return;
    const now = performance.now();
    const dt = last ? Math.min(0.25, (now - last) / 1000) : 0;
    last = now;
    // the neutral pose follows the visitor's grip over a few seconds
    if (!neutral) neutral = { beta: event.beta, gamma: event.gamma };
    const follow = 1 - Math.exp(-dt / 4);
    neutral.beta += (event.beta - neutral.beta) * follow;
    neutral.gamma += (event.gamma - neutral.gamma) * follow;

    const db = event.beta - neutral.beta;
    const dg = event.gamma - neutral.gamma;
    // map device axes to screen axes for the current orientation
    const angle = (screen.orientation?.angle ?? 0) % 360;
    let x: number;
    let y: number;
    if (angle === 90) [x, y] = [db, dg];
    else if (angle === 270) [x, y] = [-db, -dg];
    else if (angle === 180) [x, y] = [-dg, db];
    else [x, y] = [dg, -db];
    set("tilt", soft(x / 22), soft(y / 22));
  };

  window.addEventListener("deviceorientation", onOrientation);
  return () => window.removeEventListener("deviceorientation", onOrientation);
}
