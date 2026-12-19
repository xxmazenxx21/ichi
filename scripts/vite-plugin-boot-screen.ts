// Vite plugin: the static boot screen (CLAUDE.md §10 — first paint needs no JS).
//
// Fills the markers in index.html, in dev and in the build:
//   <!-- boot:modulepreload --> → <link rel="modulepreload"> for the intro's lazy
//                                 GSAP plugin chunks (build only: hashed names)
//   <!-- boot:font-preload -->  → <link rel="preload" as="font"> for the ring fonts listed
//                                 in src/lib/boot-fonts.ts (none today: see there why)
//   <!-- boot:critical-css -->  → <style> with src/critical.css, its fonts
//                                 inlined as data URIs
//   <!-- boot:hero-poster -->   → <link rel="preload"> for the hero poster (one per layout)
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
import { PRELOADED_RING_FONTS } from "../src/lib/boot-fonts.ts";
import { INTRO_MODE } from "../src/lib/motion-tokens.ts";
import { HERO_SPLIT_MEDIA, heroPoster, posterSrcSet, type HeroPosterArt } from "../src/data/hero-poster.ts";

const MARKERS = {
  modulepreload: "<!-- boot:modulepreload -->",
  fonts: "<!-- boot:font-preload -->",
  css: "<!-- boot:critical-css -->",
  poster: "<!-- boot:hero-poster -->",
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

/** the url() of the first woff2 @font-face for `family` in a stylesheet, or null */
function fontFaceUrl(css: string, family: string): string | null {
  for (const [face] of css.matchAll(/@font-face\s*\{[^}]*\}/g)) {
    const named = new RegExp(`font-family:\\s*(["']?)${family}\\1\\s*[;}]`).test(face);
    const url = /url\(\s*["']?([^"')]+\.woff2)["']?\s*\)/.exec(face)?.[1];
    if (named && url) return url;
  }
  return null;
}

/**
 * A preload for each ring font listed in src/lib/boot-fonts.ts, so it starts
 * with the HTML instead of when the main JS calls document.fonts.load. The list
 * is empty today: on Slow 4G a preloaded font takes bandwidth from the CSS and
 * the main JS, which FCP and the intro wait for (measured; see boot-fonts.ts).
 * The URL is the one the page's CSS really uses: read from the emitted
 * stylesheet in the build (hashed names included, if a font ever moves into
 * the bundle), from src/index.css in dev — so it can never miss the request.
 */
function fontPreloadTags(ctx: IndexHtmlTransformContext, indexCss: string, base: string): string {
  const sheets = ctx.bundle
    ? Object.values(ctx.bundle).flatMap((out) =>
        out.type === "asset" && out.fileName.endsWith(".css") ? [String(out.source)] : [],
      )
    : [fs.readFileSync(indexCss, "utf8")];
  return PRELOADED_RING_FONTS.map((family) => {
    const url = sheets.map((css) => fontFaceUrl(css, family)).find(Boolean);
    if (!url) throw new Error(`[boot-screen] no woff2 @font-face found for "${family}"`);
    // a built sheet links relative to itself (../fonts/x.woff2 stays /fonts/x.woff2 with base "/")
    const href = /^(\/|https?:|data:)/.test(url) ? url : `${base}${url.replace(/^(\.\.?\/)+/, "")}`;
    return `<link rel="preload" as="font" type="font/woff2" crossorigin fetchpriority="low" href="${href}" />`;
  }).join("");
}

/** url("/fonts/x.woff2") → data URI: critical.css holds only tiny faces, inlined so nothing waits on them */
function inlineFonts(css: string, publicDir: string): string {
  return css.replace(/url\("(\/fonts\/[\w.-]+\.woff2)"\)/g, (_match, url: string) => {
    const bytes = fs.readFileSync(path.join(publicDir, url));
    return `url("data:font/woff2;base64,${bytes.toString("base64")}")`;
  });
}

/**
 * Preload the AVIF candidates of each art-directed poster, with the
 * <picture>'s own media and sizes, so the browser fetches the one file it will
 * render (and only that one: the media queries exclude each other).
 * Low priority: the poster stays hidden until the intro closes (it is neither the
 * first paint nor the LCP), so it must not compete with the main JS; it is
 * still early enough to be decoded long before that.
 */
function posterPreloadTags(): string {
  const tag = (art: HeroPosterArt, media: string) =>
    `<link rel="preload" as="image" type="image/avif" fetchpriority="low" media="${media}"` +
    ` imagesrcset="${posterSrcSet(art, "avif")}" imagesizes="${art.sizes}" />`;
  return tag(heroPoster.split, HERO_SPLIT_MEDIA) + tag(heroPoster.stack, `not all and ${HERO_SPLIT_MEDIA}`);
}

export function bootScreen(): Plugin {
  let cssFile = "";
  let indexCssFile = "";
  let publicDir = "";
  let base = "/";

  return {
    name: "ichi:boot-screen",
    configResolved(config) {
      cssFile = path.resolve(config.root, "src/critical.css");
      indexCssFile = path.resolve(config.root, "src/index.css");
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
        for (const marker of Object.values(MARKERS)) {
          if (!html.includes(marker)) throw new Error(`[boot-screen] index.html is missing ${marker}`);
        }
        const css = inlineFonts(minifyCss(fs.readFileSync(cssFile, "utf8")), publicDir);
        // function replacers: a "$" in the inserted text must stay literal
        return html
          .replace(MARKERS.modulepreload, () => modulepreloadTags(ctx, base))
          .replace(MARKERS.fonts, () => fontPreloadTags(ctx, indexCssFile, base))
          .replace(MARKERS.css, () => `<style>${css}</style>`)
          .replace(MARKERS.poster, () => posterPreloadTags())
          .replace(MARKERS.screen, () => bootScreenHtml())
          .replace(MARKERS.introMode, () => INTRO_MODE)
          .replace(MARKERS.introSeenKey, () => INTRO_SEEN_KEY);
      },
    },
  };
}
