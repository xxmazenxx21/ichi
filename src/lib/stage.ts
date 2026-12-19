import { useSyncExternalStore } from "react";

// The page's one 3D stage (cafe-motion §5), seen from the main bundle.
//
// The stage itself (three, R3F, drei, the hero model) is a lazy chunk:
// src/three/stage.tsx. This module is the small, always-loaded side of it:
//
//   requestStage()  the intro calls it once its timeline starts (CLAUDE.md §10:
//                   "the 3D loads as a lazy chunk after the intro starts");
//                   App then mounts <StageHost/>, which imports the chunk
//   revealHero()    the intro calls it when it closes: the
//                   hero is about to be seen, so the poster may show and the
//                   stage may render. Before that, the poster is hidden (it
//                   must not be an LCP candidate behind the intro overlay) and
//                   the stage stays paused under the overlay
//   status          the stage chunk reports how far it got; the hero fades its
//                   poster out once the 3D is "live"
//   pour            the pour's own 3D (a second View, its own lazy chunk):
//                   requestPour() once the intro is over and the hero model is in
//                   (or the visitor is halfway through the hero); the pour's
//                   scene reports "live" after its first drawn frame, and
//                   whether its big words are drawn in 3D or left to the DOM
//   heroCup         where the hero's cup is on screen, written by the 3D camera
//                   each frame it draws; the pour's lens opens from it
//
//   idle      nothing requested yet
//   loading   chunk, GPU tier, model or first frame still coming
//   ready     the first frame was drawn under the intro (shaders compiled,
//             buffers uploaded); waiting for the reveal
//   live      the 3D is on screen: the poster can go
//   fallback  no WebGL, the chunk failed, or the context was lost: the poster
//             stays and everything still reads

export type StageStatus = "idle" | "loading" | "ready" | "live" | "fallback";

export type StageSnapshot = {
  readonly requested: boolean;
  readonly revealed: boolean;
  readonly status: StageStatus;
  /** the pour's 3D: none → requested (chunk loading, shaders compiling) → live, or failed */
  readonly pour: PourStatus;
  /** the pour draws its big words in 3D (mid/high tiers); otherwise the DOM shows them */
  readonly pourWords3d: boolean;
};

export type PourStatus = "none" | "requested" | "live" | "failed";

/** a class on <html>: CSS shows the hero poster only once the hero is revealed */
export const HERO_REVEALED_CLASS = "hero-revealed";

let snapshot: StageSnapshot = {
  requested: false,
  revealed: false,
  status: "idle",
  pour: "none",
  pourWords3d: false,
};
const listeners = new Set<() => void>();

function set(next: Partial<StageSnapshot>) {
  const merged = { ...snapshot, ...next };
  if (
    merged.requested === snapshot.requested &&
    merged.revealed === snapshot.revealed &&
    merged.status === snapshot.status &&
    merged.pour === snapshot.pour &&
    merged.pourWords3d === snapshot.pourWords3d
  ) {
    return;
  }
  snapshot = merged;
  for (const listener of listeners) listener();
}

export const stage = {
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  getSnapshot(): StageSnapshot {
    return snapshot;
  },
  /** chunk side: report progress through the states above (never back out of fallback) */
  setStatus(status: StageStatus): void {
    if (snapshot.status === "fallback" && status !== "fallback") return;
    set({ status });
  },
  /** chunk side: the pour's 3D drew its first frame (or gave up) */
  setPour(pour: "live" | "failed", words3d = false): void {
    if (snapshot.pour === "failed") return;
    set({ pour, pourWords3d: pour === "live" && words3d });
  },
};

/** start loading the 3D chunk (idempotent) */
export function requestStage(): void {
  set({ requested: true });
}

/** the hero is about to be seen: show its poster, let the stage render (idempotent) */
export function revealHero(): void {
  document.documentElement.classList.add(HERO_REVEALED_CLASS);
  set({ revealed: true });
}

/** load the pour's 3D (idempotent): its chunk, its shaders, its first frame */
export function requestPour(): void {
  if (snapshot.pour === "none") set({ pour: "requested" });
}

/**
 * The hero cup on screen, in client px: its middle and its apparent radius.
 * Written by the 3D camera (src/three/hero/hero-camera.tsx) on every frame it
 * draws; `valid` once it has been written. Mutable on purpose, read per frame.
 */
export const heroCup = { x: 0, y: 0, radius: 0, valid: false };

export function useStage(): StageSnapshot {
  return useSyncExternalStore(stage.subscribe, stage.getSnapshot, stage.getSnapshot);
}
