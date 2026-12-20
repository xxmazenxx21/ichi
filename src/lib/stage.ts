import { useSyncExternalStore } from "react";

// The page's one 3D stage (cafe-motion §5), seen from the main bundle.
//
// The stage itself (three, R3F, drei, the hero model) is a lazy chunk:
// src/three/stage.tsx. This module is the small, always-loaded side of it:
//
//   requestStage()  App calls it when the intro has closed (CLAUDE.md §10);
//                   App then mounts <StageHost/>, which imports the chunk
//   revealHero()    the intro calls it as it hands off: the page is about to be
//                   seen, so the stage may render. The giraffe's poster is already
//                   painted under the intro
//   status          the stage chunk reports how far it got; the hero fades its
//                   poster out once the 3D is "live"
//   pour            the pour's own 3D (a second View, its own lazy chunk):
//                   requestPour() once the intro is over and the hero model is in
//                   (or the visitor is halfway through the hero); the pour's
//                   scene reports "live" after its first drawn frame, and
//                   whether its big words are drawn in 3D or left to the DOM
//   drinks          the signature drinks' 3D (a third lazy chunk): requestDrinks() once the
//                   giraffe is drawn by its layers, because the first cup goes into its mouth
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

/**
 * What draws the giraffe: the poster (one image) → its 3D ("live"), or its layers as images:
 * "images" asks for them (low tiers, no WebGL), "dom" once they are on screen.
 */
export type GiraffeStatus = "poster" | "images" | "dom" | "live";

export type StageSnapshot = {
  readonly giraffe: GiraffeStatus;
  readonly requested: boolean;
  readonly revealed: boolean;
  readonly status: StageStatus;
  /** the pour's 3D: none → requested (chunk loading, shaders compiling) → live, or failed */
  readonly pour: PourStatus;
  /** the pour draws its big words in 3D (mid/high tiers); otherwise the DOM shows them */
  readonly pourWords3d: boolean;
  /** the signature drinks' 3D, the same states as the pour's */
  readonly drinks: DrinksStatus;
};

export type DrinksStatus = "none" | "requested" | "live" | "failed";

export type PourStatus = "none" | "requested" | "live" | "failed";

let snapshot: StageSnapshot = {
  giraffe: "poster",
  requested: false,
  revealed: false,
  status: "idle",
  pour: "none",
  pourWords3d: false,
  drinks: "none",
};
const listeners = new Set<() => void>();

function set(next: Partial<StageSnapshot>) {
  const merged = { ...snapshot, ...next };
  if (
    merged.giraffe === snapshot.giraffe &&
    merged.requested === snapshot.requested &&
    merged.revealed === snapshot.revealed &&
    merged.status === snapshot.status &&
    merged.pour === snapshot.pour &&
    merged.pourWords3d === snapshot.pourWords3d &&
    merged.drinks === snapshot.drinks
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
  /** chunk side: who draws the giraffe now */
  setGiraffe(giraffe: GiraffeStatus): void {
    if (snapshot.status === "fallback" && giraffe === "live") return;
    set({ giraffe });
  },
  /** chunk side: the pour's 3D drew its first frame (or gave up) */
  setPour(pour: "live" | "failed", words3d = false): void {
    if (snapshot.pour === "failed") return;
    set({ pour, pourWords3d: pour === "live" && words3d });
  },
  /** chunk side: the first cup is drawn (or the drinks' 3D gave up) */
  setDrinks(drinks: "live" | "failed"): void {
    if (snapshot.drinks === "failed") return;
    set({ drinks });
  },
};

/** start loading the 3D chunk (idempotent) */
export function requestStage(): void {
  set({ requested: true });
}

/** the hero is about to be seen: let the stage render (idempotent) */
export function revealHero(): void {
  set({ revealed: true });
}

/** load the pour's 3D (idempotent): its chunk, its shaders, its first frame */
export function requestPour(): void {
  if (snapshot.pour === "none") set({ pour: "requested" });
}

/** load the signature drinks' 3D (idempotent) */
export function requestDrinks(): void {
  if (snapshot.drinks === "none") set({ drinks: "requested" });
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
