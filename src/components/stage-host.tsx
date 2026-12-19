import { Component, lazy, Suspense, useEffect, type ReactNode } from "react";

import { bootProgress } from "@/lib/boot-progress";
import { HERO_3D_TASK } from "@/lib/boot-tasks";
import { stage, useStage } from "@/lib/stage";

/** the whole 3D stage: three, R3F, drei and the scenes — its own chunk (src/three/stage.tsx) */
const Stage = lazy(() => import("@/three/stage"));

/**
 * The small prepare chunk (GPU tier, then the GLB download) starts together
 * with the 3D chunk, so the model downloads in parallel with the code instead
 * of after it. The stage awaits the same promise.
 */
function startPrepare() {
  import("@/three/prepare").then((m) => m.prepareStage()).catch(() => undefined);
}

/** the poster covers: the 3D never stands between the visitor and the page */
function giveUp() {
  stage.setStatus("fallback");
  bootProgress.done(HERO_3D_TASK);
}

/**
 * Mounts the lazy 3D stage once the intro asked for it (lib/stage.ts:
 * requestStage). Browsers without WebGL never download the chunk; a failed
 * chunk or a renderer that cannot start falls back to the poster.
 */
export function StageHost() {
  const { requested, status } = useStage();
  const webgl = typeof WebGLRenderingContext !== "undefined";
  useEffect(() => {
    if (requested && webgl) startPrepare();
  }, [requested, webgl]);
  if (!requested || status === "fallback") return null;
  if (!webgl) {
    queueMicrotask(giveUp);
    return null;
  }
  return (
    <StageBoundary>
      <Suspense fallback={null}>
        <Stage />
      </Suspense>
    </StageBoundary>
  );
}

class StageBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.warn("[stage] the 3D stage could not start; the poster stays", error);
    giveUp();
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}
