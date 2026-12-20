import { PerformanceMonitor, View } from "@react-three/drei";
import { extend, useThree } from "@react-three/fiber";
import {
  Component,
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import * as THREE from "three";

import { bootProgress } from "@/lib/boot-progress";
import { STAGE_TASK } from "@/lib/boot-tasks";
import { GIRAFFE_DOM_MAX_LEVEL } from "@/lib/giraffe-plan";
import { stage, useStage } from "@/lib/stage";

import { prepareStage } from "./prepare";
import { maxDpr, type Quality, type QualityLevel } from "./quality";
import { rig } from "./rig";
import { StageRoot } from "./stage-root";

// The page's one WebGL canvas (cafe-motion §5): fixed behind the DOM, a drei
// <View> per section (the giraffe, the signature drinks), <View.Port/> inside. Lazy:
// this whole module and everything under src/three/ is its own chunk.
//
// - Quality: detect-gpu picks the starting level; drei's PerformanceMonitor
//   steps it down (DPR) if frames drop.
// - It draws only while one of its sections is revealed and on screen and
//   the tab is visible; otherwise the loop sleeps ("demand", nothing invalidates).
// - Reduced motion never loads it: every section has its still (stage-host.tsx).
// - The canvas is transparent: the background is the page's own, so the poster,
//   the page and the 3D match to the pixel.

/** background work (boot-tasks.ts): reported, never waited for */
const task = bootProgress.add(STAGE_TASK, { weight: 6, critical: false });

/** dev only, `?perf`: r3f-perf's overlay (the production build drops this branch and the import) */
const DevPerf =
  import.meta.env.DEV && new URLSearchParams(window.location.search).has("perf")
    ? lazy(async () => {
        // r3f-perf renders its own three elements: register the full namespace (dev only)
        extend((await import("three")) as unknown as Parameters<typeof extend>[0]);
        const m = await import("r3f-perf");
        return { default: m.Perf };
      })
    : null;

/** dev only: `?monitor=off` keeps the level where it starts (QA: frame rates per tier) */
const NO_MONITOR = import.meta.env.DEV && new URLSearchParams(window.location.search).get("monitor") === "off";

/** the signature drinks: asked for while the giraffe is on screen */
const DrinksScene = lazy(() => import("./drinks/drinks-scene"));
/** the giraffe's 3D layers (mid and high tiers) */
const GiraffeScene = lazy(() => import("./giraffe/giraffe-scene"));

/** renderer options: NeutralToneMapping on both sides (Blender: "Khronos PBR Neutral") */
const GL_PROPS = {
  antialias: true,
  alpha: true,
  powerPreference: "high-performance",
  toneMapping: THREE.NeutralToneMapping,
  toneMappingExposure: rig.exposure,
} as const;

function giveUp(reason: unknown) {
  if (reason) console.warn("[stage] falling back to the images:", reason);
  stage.setStatus("fallback");
  task.done();
}

export default function Stage() {
  const [quality, setQuality] = useState<Quality | null>(null);

  useEffect(() => {
    // the chunk itself is the largest part of the wait
    task.report(0.4);
    stage.setStatus("loading");
    let cancelled = false;
    prepareStage().then(
      (q) => {
        if (cancelled) return;
        if (!q) return giveUp("no WebGL");
        task.report(0.7);
        setQuality(q);
      },
      (error: unknown) => {
        if (!cancelled) giveUp(error);
      },
    );
    return () => {
      cancelled = true;
      // reduced motion was switched on: the sections show their stills
      stage.reset();
    };
  }, []);

  return quality ? <StageCanvas quality={quality} /> : null;
}

function usePageVisible(): boolean {
  return useSyncExternalStore(
    (notify) => {
      document.addEventListener("visibilitychange", notify);
      return () => document.removeEventListener("visibilitychange", notify);
    },
    () => document.visibilityState === "visible",
  );
}

/** true once `on` has held for `ms` (false again as soon as it drops) */
function useWarmedUp(on: boolean, ms: number): boolean {
  const [warm, setWarm] = useState(false);
  useEffect(() => {
    if (!on) return;
    const id = window.setTimeout(() => setWarm(true), ms);
    return () => {
      window.clearTimeout(id);
      setWarm(false);
    };
  }, [on, ms]);
  return on && warm;
}

/**
 * Whether any of the elements is on screen. One boolean for all of them: a hand-over from one scene to the next
 * changes nothing, so it re-renders nothing (one flag per element re-rendered the whole stage: 43–107 ms at 4× CPU).
 */
function useAnyOnScreen(a: HTMLElement | null, b: HTMLElement | null): boolean {
  const [onScreen, setOnScreen] = useState(false);
  useEffect(() => {
    const elements = [a, b].filter((e): e is HTMLElement => e !== null);
    if (!elements.length) return;
    const seen = new Map<Element, boolean>();
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) seen.set(entry.target, entry.isIntersecting);
        setOnScreen([...seen.values()].some(Boolean));
      },
      { rootMargin: "1px" },
    );
    for (const e of elements) io.observe(e);
    return () => io.disconnect();
  }, [a, b]);
  return onScreen;
}

function StageCanvas({ quality }: { quality: Quality }) {
  const [level, setLevel] = useState<QualityLevel>(quality.level);
  const { revealed, drinks } = useStage();
  const pageVisible = usePageVisible();

  const [views] = useState(() => ({
    giraffe: document.getElementById("giraffe-view"),
    drinks: document.getElementById("drinks-view"),
  }));
  // the giraffe in 3D, or (low tiers) as images: decided once, at the tier the page starts on, and kept —
  // a later step down only lowers the DPR. With the images the canvas sleeps while the giraffe is on screen.
  const [giraffe3d, setGiraffe3d] = useState(() => quality.level > GIRAFFE_DOM_MAX_LEVEL);
  const giraffeView = giraffe3d ? views.giraffe : null;
  useEffect(() => {
    if (!giraffe3d) stage.setGiraffe("images");
  }, [giraffe3d]);
  const onScreen = useAnyOnScreen(giraffeView, views.drinks);
  const active = revealed && pageVisible && onScreen;

  // PerformanceMonitor samples real frame rates; we move one level at a time.
  // (Its own flipflops counter also counts inclines that change nothing — a
  // steady 60 fps at the top level would trip it — so reversals are counted
  // here: after two, the level stops climbing back and stays where it is.)
  const reversals = useRef({ last: 0 as -1 | 0 | 1, count: 0, at: 0 });
  // a level change re-sizes the canvas (DPR): the monitor's verdicts wait a few seconds
  const settling = () => performance.now() - reversals.current.at < 3000;
  const decline = () => {
    if (level === 0 || settling()) return;
    reversals.current.at = performance.now();
    if (reversals.current.last === 1) reversals.current.count++;
    reversals.current.last = -1;
    setLevel((level - 1) as QualityLevel);
  };
  const incline = () => {
    if (level >= quality.level || reversals.current.count >= 2 || settling()) return;
    reversals.current.at = performance.now();
    if (reversals.current.last === -1) reversals.current.count++;
    reversals.current.last = 1;
    setLevel((level + 1) as QualityLevel);
  };
  const monitoring = useWarmedUp(active && !NO_MONITOR, 2000);
  // dev only: force a level from the console or Playwright (QA: a step-down mid-scene)
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    (window as unknown as { __stageLevel?: (l: QualityLevel) => void }).__stageLevel = setLevel;
  }, []);

  return (
    <>
      <div
        className="stage-canvas"
        aria-hidden="true"
        // for QA and the report: what detect-gpu said, and where the stage runs now
        data-gpu-tier={quality.gpuTier}
        data-gpu-detection={quality.detection}
        data-quality={level}
        // whether the loop is awake (false: every scene off screen, or a hidden tab)
        data-active={active}
      >
        <StageRoot
          dpr={[1, maxDpr(level, quality.phone)]}
          frameloop={active ? "always" : "demand"}
          gl={GL_PROPS}
          onCreated={({ gl }) => {
            gl.setClearColor(0x000000, 0);
            stage.setStatus("live");
            task.done();
          }}
          onError={(error) => giveUp(error)}
        >
          <ContextLossFallback />
          <StageLoop active={active} />
          {/* measured only after a warm-up: the first frames (bakes, compiles) are not the scene */}
          {monitoring ? <PerformanceMonitor onDecline={decline} onIncline={incline} /> : null}
          <View.Port />
          {DevPerf ? (
            <Suspense fallback={null}>
              <DevPerf position="bottom-left" />
            </Suspense>
          ) : null}
        </StageRoot>
      </div>
      {giraffeView
        ? createPortal(
            <View className="stage-view" index={1}>
              <GiraffeErrorGate onFail={() => setGiraffe3d(false)}>
                <Suspense fallback={null}>
                  <GiraffeScene view={giraffeView} phone={quality.phone} />
                </Suspense>
              </GiraffeErrorGate>
            </View>,
            giraffeView,
          )
        : null}
      {views.drinks && (drinks === "requested" || drinks === "live")
        ? createPortal(
            // after the giraffe's: the cup is drawn over the painting
            <View className="stage-view" index={2}>
              <DrinksErrorGate>
                <Suspense fallback={null}>
                  {/* decided once, like the giraffe: a later step down only lowers the DPR */}
                  <DrinksScene lite={quality.level <= 1} phone={quality.phone} envResolution={quality.envResolution} />
                </Suspense>
              </DrinksErrorGate>
            </View>,
            views.drinks,
          )
        : null}
    </>
  );
}

/** the giraffe's chunk failing: its layers come as images instead */
class GiraffeErrorGate extends Component<{ children: ReactNode; onFail: () => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.warn("[stage] the giraffe's 3D failed:", error);
    this.props.onFail();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** the drinks' chunk failing: the section shows its stills */
class DrinksErrorGate extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.warn("[stage] the drinks' 3D failed:", error);
    stage.setDrinks("failed");
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/**
 * A lost WebGL context (GPU reset, too many contexts) hands the sections back to
 * their images. The listener is removed on unmount, before R3F forces its own
 * context loss while disposing the canvas.
 */
function ContextLossFallback() {
  const canvas = useThree((s) => s.gl.domElement);
  useEffect(() => {
    const onLost = (event: Event) => {
      event.preventDefault();
      giveUp("WebGL context lost");
    };
    canvas.addEventListener("webglcontextlost", onLost);
    return () => canvas.removeEventListener("webglcontextlost", onLost);
  }, [canvas]);
  return null;
}

/**
 * Wakes and sleeps the loop. Going to sleep it clears the canvas, so no stale
 * frame is left behind the page.
 */
function StageLoop({ active }: { active: boolean }) {
  const gl = useThree((s) => s.gl);
  const invalidate = useThree((s) => s.invalidate);

  useEffect(() => {
    if (active) {
      invalidate();
      return;
    }
    gl.setScissorTest(false);
    gl.clear();
  }, [active, gl, invalidate]);

  return null;
}
