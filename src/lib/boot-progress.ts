import { useSyncExternalStore } from "react";

// Real loading progress for the intro (CLAUDE.md §8, scene 0).
//
// It tracks what the hero's first frame needs before the lens may open onto
// it: the fonts and the hero poster (critical, registered in boot-tasks.ts).
// Background work registers too, as non-critical — e.g. the 3D stage
// (src/three/stage.tsx) — so it can be reported and debugged, but it never
// holds the ring or the iris: the poster covers until the 3D crossfades in.
//
//   const task = bootProgress.add("hero-3d", { weight: 6, critical: false });
//   task.report(fraction); // 0 → 1
//   task.done();
//
// progress   = finished share of the *critical* task weights (0 → 1): the ring.
// ready      = every *critical* task is done.
// background = finished share of the non-critical weights (reporting only).
// Nothing is faked: work that finished before anyone looked simply counts as
// done, so a warm cache shows no waiting at all.

export type BootTaskOptions = {
  /** relative size of the work; default 1 */
  weight?: number;
  /** part of the hero's first frame: counts for the ring and must finish before the iris; default true */
  critical?: boolean;
};

export type BootTask = {
  /** fraction 0 → 1; never goes backwards */
  report(fraction: number): void;
  done(): void;
};

export type BootSnapshot = { readonly progress: number; readonly ready: boolean; readonly background: number };

type TaskState = { weight: number; critical: boolean; fraction: number };

const tasks = new Map<string, TaskState>();
const listeners = new Set<() => void>();
let snapshot: BootSnapshot = { progress: 1, ready: true, background: 1 };

function recompute() {
  const sums = { critical: [0, 0], background: [0, 0] };
  let ready = true;
  for (const task of tasks.values()) {
    const sum = task.critical ? sums.critical : sums.background;
    sum[0] += task.weight;
    sum[1] += task.weight * task.fraction;
    if (task.critical && task.fraction < 1) ready = false;
  }
  const share = ([total, loaded]: number[]) => (total === 0 ? 1 : loaded / total);
  const progress = share(sums.critical);
  const background = share(sums.background);
  if (progress === snapshot.progress && ready === snapshot.ready && background === snapshot.background) return;
  snapshot = { progress, ready, background };
  for (const listener of listeners) listener();
}

function add(id: string, { weight = 1, critical = true }: BootTaskOptions = {}): BootTask {
  if (!tasks.has(id)) {
    tasks.set(id, { weight, critical, fraction: 0 });
    recompute();
  }
  const report = (fraction: number) => {
    const task = tasks.get(id);
    if (!task) return;
    const next = Math.min(1, Math.max(task.fraction, fraction));
    if (next === task.fraction) return;
    task.fraction = next;
    recompute();
  };
  return { report, done: () => report(1) };
}

export const bootProgress = {
  add,

  /** add a task that is done when the promise settles — a failed asset must not block the page */
  track(id: string, work: Promise<unknown>, options?: BootTaskOptions): BootTask {
    const task = add(id, options);
    work.then(task.done, task.done);
    return task;
  },

  /** mark a task done by id (no-op if it was never added) */
  done(id: string): void {
    if (tasks.has(id)) add(id).done();
  },

  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },

  getSnapshot(): BootSnapshot {
    return snapshot;
  },

  /** resolves once every critical task is done */
  whenReady(): Promise<void> {
    if (snapshot.ready) return Promise.resolve();
    return new Promise((resolve) => {
      const unsubscribe = bootProgress.subscribe(() => {
        if (!snapshot.ready) return;
        unsubscribe();
        resolve();
      });
    });
  },
};

/** live { progress, ready } for React */
export function useBootProgress(): BootSnapshot {
  return useSyncExternalStore(bootProgress.subscribe, bootProgress.getSnapshot, bootProgress.getSnapshot);
}
