import { useSyncExternalStore } from "react";

// Device-tilt permission (cafe-motion §7). The page asks once the intro has
// closed (App: askTiltPermission); the hero reads.
//
//   'not-asked'    nobody asked yet (iOS: the hero has not been tapped)
//   'granted'      tilt events may be used (iOS: the visitor allowed it;
//                  Android: no prompt exists)
//   'denied'       iOS: the visitor said no → drag-to-look fallback
//   'unsupported'  no motion sensor API here (desktop, insecure context)
//
// Even with 'granted', the hero must fall back to drag if no deviceorientation
// event with real angles arrives (some Android devices have no gyroscope).

export type TiltPermission = "granted" | "denied" | "unsupported" | "not-asked";

type OrientationEventWithPermission = typeof DeviceOrientationEvent & {
  requestPermission?: () => Promise<"granted" | "denied">;
};

let permission: TiltPermission = "not-asked";
/** an iOS prompt is open: a second tap must not ask again */
let asking = false;
const listeners = new Set<() => void>();

function setPermission(next: TiltPermission) {
  if (next === permission) return;
  permission = next;
  for (const listener of listeners) listener();
}

/**
 * Call it synchronously inside a click/tap handler, before any `await`:
 * iOS only shows its prompt from a user gesture. Android and desktop get no
 * prompt — the answer is decided on the spot. Safe to call more than once.
 */
export function requestTiltPermission(): void {
  if (permission !== "not-asked" || asking) return;

  if (typeof DeviceOrientationEvent === "undefined" || !window.isSecureContext) {
    setPermission("unsupported");
    return;
  }

  const OrientationEvent = DeviceOrientationEvent as OrientationEventWithPermission;
  if (typeof OrientationEvent.requestPermission === "function") {
    // iOS 13+ Safari: the system prompt; the promise settles after the visitor answers
    asking = true;
    OrientationEvent.requestPermission()
      .then(
        (result) => setPermission(result === "granted" ? "granted" : "denied"),
        () => setPermission("denied"),
      )
      .finally(() => {
        asking = false;
      });
    return;
  }

  // No permission model (Android, desktop browsers). The API exists on desktop
  // too, but without a sensor: a touch-first device is the honest signal here.
  setPermission(window.matchMedia("(pointer: coarse)").matches ? "granted" : "unsupported");
}

/**
 * Ask as early as the platform allows. Android and desktop need no prompt: at once.
 * iOS only shows its prompt from a tap, and the intro plays by itself, so the
 * first tap on the hero asks (a drag or a scroll is not a click: it never does).
 * Returns the cleanup.
 */
export function askTiltPermission(surface: HTMLElement): () => void {
  const needsTap =
    typeof DeviceOrientationEvent !== "undefined" &&
    typeof (DeviceOrientationEvent as OrientationEventWithPermission).requestPermission === "function";
  if (!needsTap) {
    requestTiltPermission();
    return () => {};
  }
  surface.addEventListener("click", requestTiltPermission, { once: true });
  return () => surface.removeEventListener("click", requestTiltPermission);
}

export function getTiltPermission(): TiltPermission {
  return permission;
}

export function subscribeTiltPermission(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** live permission for React (the hero reads this to choose tilt or drag) */
export function useTiltPermission(): TiltPermission {
  return useSyncExternalStore(subscribeTiltPermission, getTiltPermission, getTiltPermission);
}
