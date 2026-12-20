import { useSyncExternalStore } from "react";

// The page's one 3D stage (cafe-motion §5), seen from the main bundle.
//
// The stage itself (three, R3F, drei, the scenes) is a lazy chunk:
// src/three/stage.tsx. This module is the small, always-loaded side of it:
//
//   requestStage()  App calls it when the intro has closed (CLAUDE.md §10);
//                   <StageHost/> then imports the chunk
//   revealPage()    the intro calls it as it hands off: the page is about to be
//                   seen, so the stage may render. The giraffe's poster is already
//                   painted under the intro
//   status          the stage chunk reports how far it got
//   giraffe         who draws it: its poster covers until the layers are in
//   drinks          the signature drinks' 3D (its own lazy chunk): requestDrinks() once the
//                   giraffe is drawn by its layers, because the first cup goes into its mouth
//
//   idle      nothing requested yet
//   loading   chunk or GPU tier still coming
//   live      the renderer is up
//   fallback  no WebGL, the chunk failed, or the context was lost: the sections
//             show their images and everything still reads

export type StageStatus = "idle" | "loading" | "live" | "fallback";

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
  /** the signature drinks' 3D: none → requested (chunk loading, shaders compiling) → live, or failed */
  readonly drinks: DrinksStatus;
};

export type DrinksStatus = "none" | "requested" | "live" | "failed";

let snapshot: StageSnapshot = {
  giraffe: "poster",
  requested: false,
  revealed: false,
  status: "idle",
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
  /** chunk side: the stage left the page (reduced motion switched on). A fallback stays one */
  reset(): void {
    if (snapshot.status !== "fallback") set({ status: "idle", giraffe: "poster", drinks: "none" });
  },
  /** chunk side: who draws the giraffe now */
  setGiraffe(giraffe: GiraffeStatus): void {
    if (snapshot.status === "fallback" && giraffe === "live") return;
    set({ giraffe });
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

/** the page is about to be seen: let the stage render (idempotent) */
export function revealPage(): void {
  set({ revealed: true });
}

/** load the signature drinks' 3D (idempotent) */
export function requestDrinks(): void {
  if (snapshot.drinks === "none") set({ drinks: "requested" });
}

export function useStage(): StageSnapshot {
  return useSyncExternalStore(stage.subscribe, stage.getSnapshot, stage.getSnapshot);
}
