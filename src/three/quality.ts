import { getGPUTier } from "@pmndrs/detect-gpu";

// Quality tiers (cafe-motion §5). They only change quality — resolution,
// effects, mesh density. They never remove the story, the lens, the hero
// model, the pour or the menu.
//
//   level  name   DPR max            finish (vignette + grain)   env map   contact shadow
//   0      low    1                  off                         64 px     256 px
//   1      low+   1                  off                         128 px    256 px
//   2      mid    1.5                on                          128 px    512 px
//   3      high   2 (phones 1.5)     on                          256 px    1024 px
//
// The GPU tier picks the starting level and the model (phones and weak GPUs
// get the mobile GLB, about half the triangles); drei's PerformanceMonitor
// then steps the level down at runtime if frames drop (and back up, never
// above where it started). Only DPR and the finish change at runtime: the
// environment and the contact shadow are baked once, the model never swaps.

/** where scripts/vite-plugin-gpu-benchmarks.ts serves detect-gpu's data (same origin, no CDN) */
const BENCHMARKS_URL = `${import.meta.env.BASE_URL}gpu-benchmarks`;

export type QualityLevel = 0 | 1 | 2 | 3;

export type Quality = {
  /** where the stage starts, and the ceiling for PerformanceMonitor's inclines */
  level: QualityLevel;
  /** detect-gpu's answer, for the report and for debugging */
  gpuTier: number;
  gpu: string;
  detection: string;
  phone: boolean;
  /** the hero's GLB, or null while the hero shows its placeholder cylinder */
  model: string | null;
  envResolution: number;
  shadowResolution: number;
};

export type LevelSettings = { dpr: number; finish: boolean };

export function levelSettings(level: QualityLevel, phone: boolean): LevelSettings {
  const desktopMax = level >= 3 ? 2 : level === 2 ? 1.5 : 1;
  // CLAUDE.md §10: DPR cap 1.5 on phones, 2 on desktop
  return { dpr: phone ? Math.min(desktopMax, 1.5) : desktopMax, finish: level >= 2 };
}

// TODO(ichi): `${import.meta.env.BASE_URL}assets/models/<name>.glb` and its -mobile version
const MODEL: { desktop: string | null; phone: string | null } = { desktop: null, phone: null };

/** `?quality=low|mid|high` forces a level (QA: compare tiers on one machine) */
function forcedLevel(): QualityLevel | null {
  const value = new URLSearchParams(window.location.search).get("quality");
  if (value === "low") return 0;
  if (value === "mid") return 2;
  if (value === "high") return 3;
  return null;
}

/** null = no usable WebGL: the poster stays */
export async function detectQuality(): Promise<Quality | null> {
  const result = await getGPUTier({ benchmarksURL: BENCHMARKS_URL });
  if (result.type === "WEBGL_UNSUPPORTED") return null;

  const phone = Boolean(result.isMobile) || window.matchMedia("(pointer: coarse) and (max-width: 1024px)").matches;
  // tier 0 (blocklisted / software GPUs) and 1 → low, 2 → mid, 3 → high.
  // A desktop GPU detect-gpu could not look up (FALLBACK, or the data did not
  // load) starts at mid: PerformanceMonitor steps it down if it struggles.
  const unknownDesktop = !phone && (result.type === "FALLBACK" || result.type === "BENCHMARK_FETCH_FAILED");
  const detected: QualityLevel = unknownDesktop
    ? 2
    : result.tier >= 3
      ? 3
      : result.tier === 2
        ? 2
        : result.tier === 1
          ? 1
          : 0;
  const level = forcedLevel() ?? detected;

  return {
    level,
    gpuTier: result.tier,
    gpu: result.gpu ?? "unknown",
    detection: result.type,
    phone,
    model: phone || level <= 1 ? MODEL.phone : MODEL.desktop,
    envResolution: level >= 3 ? 256 : level >= 1 ? 128 : 64,
    shadowResolution: level >= 3 ? 1024 : level === 2 ? 512 : 256,
  };
}
