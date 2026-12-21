// Vite plugin: the static boot screen (CLAUDE.md §10 — first paint needs no JS).
//
// Fills the markers in index.html, in dev and in the build:
//   <!-- boot:modulepreload --> → <link rel="modulepreload"> for the intro's lazy
//                                 GSAP plugin chunks (build only: hashed names)
//   <!-- boot:stage-code -->    → the URLs of the 3D's chunks, for the page to fetch during the
//                                 intro (src/lib/early-stage.ts; build only)
//   <!-- boot:font-preload -->  → <link rel="preload" as="font"> for the text weight
//                                 (src/lib/boot-fonts.ts)
//   <!-- boot:critical-css -->  → <style> with src/critical.css, its fonts
//                                 inlined as data URIs
//   <!-- boot:first-frame -->   → <link rel="preload"> for the framed painting behind the intro
//   <!-- boot:screen -->        → the boot screen markup (the intro's first frame)
//   __INTRO_MODE__, __INTRO_SEEN_KEY__ → the values the inline script decides the
//                                 intro with (motion-tokens.ts, intro-stage.ts)
//
// The markup comes from src/components/sections/intro-stage.ts — the same
// module the React intro renders — so boot screen and intro cannot drift.

import fs from "node:fs";
import path from "node:path";
import type { IndexHtmlTransformContext, Plugin } from "vite";

import { bootScreenHtml, INTRO_SEEN_KEY } from "../src/components/sections/intro-stage.ts";
import { FONT_FAMILY, PRELOADED_WEIGHT } from "../src/lib/boot-fonts.ts";
import { INTRO_MODE } from "../src/lib/motion-tokens.ts";
import { framedSizes, framedSrcSet } from "../src/data/giraffe-poster.ts";

const MARKERS = {
  modulepreload: "<!-- boot:modulepreload -->",
  stage: "<!-- boot:stage-code -->",
  fonts: "<!-- boot:font-preload -->",
  css: "<!-- boot:critical-css -->",
  poster: "<!-- boot:first-frame -->",
  screen: "<!-- boot:screen -->",
  introMode: "__INTRO_MODE__",
  introSeenKey: "__INTRO_SEEN_KEY__",
} as const;

/** whitespace and comments only — never touches values (calc() keeps its spaces) */
function minifyCss(css: string): string {
  return css
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\s+/g, " ")
    .replace(/\s*([{};])\s*/g, "$1")
    .replace(/;}/g, "}")
    .trim();
}

/**
 * The intro waits for these lazy chunks (src/lib/gsap.ts → loadGsapPlugin).
 * They stay separate chunks, out of the main bundle; preloading them lets
 * their download start with the HTML instead of after the main bundle runs.
 * Only what the intro's first frame needs: anything else is fetched once the
 * intro runs, so on a slow network its bytes do not compete with the main
 * bundle, which is what the intro waits for.
 */
const INTRO_PLUGIN_MODULES = ["gsap/MorphSVGPlugin.js"];

function modulepreloadTags(ctx: IndexHtmlTransformContext, base: string): string {
  if (!ctx.bundle) return ""; // dev: modules are served unbundled
  const files = INTRO_PLUGIN_MODULES.map((id) => {
    const chunk = Object.values(ctx.bundle!).find(
      (out) =>
        out.type === "chunk" &&
        !out.isEntry &&
        out.moduleIds.some((m) => m.replace(/\\/g, "/").endsWith(`node_modules/${id}`)),
    );
    if (!chunk) throw new Error(`[boot-screen] no chunk found for ${id}`);
    return chunk.fileName;
  });
  return [...new Set(files)].map((f) => `<link rel="modulepreload" crossorigin fetchpriority="low" href="${base}${f}" />`).join("");
}

/** the 3D, in the order the page needs it (src/three): never in the first load, always known to it */
const STAGE_MODULES = ["stage.tsx", "prepare.ts", "drinks/drinks-scene.tsx", "giraffe/giraffe-scene.tsx"];

/** their chunks and what those import, without what the page has loaded already, as one <meta> */
function stageCodeTag(ctx: IndexHtmlTransformContext, base: string): string {
  if (!ctx.bundle) return "";
  const chunks = Object.values(ctx.bundle).filter((out) => out.type === "chunk");
  const files = new Set<string>();
  const add = (file: string, to: Set<string>) => {
    if (to.has(file)) return;
    to.add(file);
    for (const next of chunks.find((c) => c.fileName === file)?.imports ?? []) add(next, to);
  };
  const loaded = new Set<string>();
  for (const chunk of chunks) if (chunk.isEntry && chunk.name === "index") add(chunk.fileName, loaded);
  for (const id of STAGE_MODULES) {
    const chunk = chunks.find((c) => c.moduleIds.some((m) => m.replace(/\\/g, "/").endsWith(`/src/three/${id}`)));
    if (!chunk) throw new Error(`[boot-screen] no chunk found for ${id}`);
    add(chunk.fileName, files);
  }
  const urls = [...files].filter((f) => !loaded.has(f)).map((f) => `${base}${f}`);
  return `<meta name="stage-code" content="${urls.join(" ")}" />`;
}

/** the url() of the woff2 @font-face for a family and weight in a stylesheet, or null */
function fontFaceUrl(css: string, family: string, weight: number): string | null {
  for (const [face] of css.matchAll(/@font-face\s*\{[^}]*\}/g)) {
    const named = new RegExp(`font-family:\\s*(["']?)${family}\\1\\s*[;}]`).test(face);
    const weighs = new RegExp(`font-weight:\\s*${weight}\\s*[;}]`).test(face) || (weight === 400 && !face.includes("font-weight"));
    const url = /url\(\s*["']?([^"')]+\.woff2)["']?\s*\)/.exec(face)?.[1];
    if (named && weighs && url) return url;
  }
  return null;
}

/**
 * The preload of the page's text weight (src/lib/boot-fonts.ts), at low priority: it must not
 * take the bandwidth of the CSS and the main JS, which the intro waits for. The URL is the one
 * the page's CSS really uses: read from the emitted stylesheet in the build (hashed names
 * included, if a font ever moves into the bundle), from src/tokens.css in dev — so it can
 * never miss the request.
 */
function fontPreloadTag(ctx: IndexHtmlTransformContext, tokensCss: string, base: string): string {
  const sheets = ctx.bundle
    ? Object.values(ctx.bundle).flatMap((out) =>
        out.type === "asset" && out.fileName.endsWith(".css") ? [String(out.source)] : [],
      )
    : [fs.readFileSync(tokensCss, "utf8")];
  const url = sheets.map((css) => fontFaceUrl(css, FONT_FAMILY, PRELOADED_WEIGHT)).find(Boolean);
  if (!url) throw new Error(`[boot-screen] no woff2 @font-face found for ${FONT_FAMILY} ${PRELOADED_WEIGHT}`);
  // a built sheet links relative to itself (../fonts/x.woff2 stays /fonts/x.woff2 with base "/")
  const href = /^(\/|https?:|data:)/.test(url) ? url : `${base}${url.replace(/^(\.\.?\/)+/, "")}`;
  return `<link rel="preload" as="font" type="font/woff2" crossorigin fetchpriority="low" href="${href}" />`;
}

/** url("/fonts/x.woff2") → data URI: critical.css holds only tiny faces, inlined so nothing waits on them */
function inlineFonts(css: string, publicDir: string): string {
  return css.replace(/url\("(\/fonts\/[\w.-]+\.woff2)"\)/g, (_match, url: string) => {
    const bytes = fs.readFileSync(path.join(publicDir, url));
    return `url("data:font/woff2;base64,${bytes.toString("base64")}")`;
  });
}

/**
 * Preload the framed painting (the giraffe's first frame, under the intro) with the
 * <picture>'s own candidates and sizes, so the browser fetches the one file it will render.
 * Low priority: the intro covers it, so it must not compete with the main JS.
 */
function posterPreloadTags(): string {
  return `<link rel="preload" as="image" type="image/avif" fetchpriority="low" imagesrcset="${framedSrcSet("avif")}" imagesizes="${framedSizes}" />`;
}

export function bootScreen(): Plugin {
  let cssFile = "";
  let tokensCssFile = "";
  let publicDir = "";
  let base = "/";

  return {
    name: "ichi:boot-screen",
    configResolved(config) {
      cssFile = path.resolve(config.root, "src/critical.css");
      tokensCssFile = path.resolve(config.root, "src/tokens.css");
      publicDir = config.publicDir;
      base = config.base;
    },
    configureServer(server) {
      server.watcher.add(cssFile);
    },
    handleHotUpdate({ file, server }) {
      // critical.css is inlined into the HTML, so a change needs a full reload
      if (path.resolve(file) === cssFile) {
        server.ws.send({ type: "full-reload" });
        return [];
      }
    },
    transformIndexHtml: {
      order: "post",
      handler(html, ctx) {
        // only the page has an intro; /menu is plain
        if (path.basename(ctx.filename) !== "index.html") return html;
        for (const marker of Object.values(MARKERS)) {
          if (!html.includes(marker)) throw new Error(`[boot-screen] index.html is missing ${marker}`);
        }
        const css = inlineFonts(minifyCss(fs.readFileSync(cssFile, "utf8")), publicDir);
        // function replacers: a "$" in the inserted text must stay literal
        return html
          .replace(MARKERS.modulepreload, () => modulepreloadTags(ctx, base))
          .replace(MARKERS.stage, () => stageCodeTag(ctx, base))
          .replace(MARKERS.fonts, () => fontPreloadTag(ctx, tokensCssFile, base))
          .replace(MARKERS.css, () => `<style>${css}</style>`)
          .replace(MARKERS.poster, () => posterPreloadTags())
          .replace(MARKERS.screen, () => bootScreenHtml())
          .replace(MARKERS.introMode, () => INTRO_MODE)
          .replace(MARKERS.introSeenKey, () => INTRO_SEEN_KEY);
      },
    },
  };
}
