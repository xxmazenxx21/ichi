// The intro's first frame, as markup — ONE source for both:
//   - the static boot screen in index.html (injected at build/dev time by
//     scripts/vite-plugin-boot-screen.ts, so it paints with no JavaScript)
//   - the React intro, which renders the same art string
// so the handover from boot screen to React cannot drift.
//
// Styles live in src/critical.css (inlined into index.html by the same plugin).
// Pure strings, no DOM: imported by vite.config.ts — keep relative imports with
// a .ts extension in this file and everything it imports.

import { WORDMARK_LETTERS, WORDMARK_VIEWBOX } from "../brand/brand-paths.ts";
import { address, brandLines, fullMenuUrl, linksUrl, mapsUrl, openingHours, site } from "../../data/site.ts";

export const INTRO_VIEWBOX = WORDMARK_VIEWBOX;

/**
 * How this visit's intro plays; INTRO_MODE (src/lib/motion-tokens.ts) says how often it is "full". The inline script in index.html decides it before
 * the first paint and writes it to <html data-intro>; critical.css and the React
 * intro both read it there, so the boot screen and React always agree.
 *   full   the stroke, the 1, the wordmark, the line
 *   quick  seen already (INTRO_MODE "first-visit" and "daily"): the wordmark, which fades into the giraffe
 *   calm   reduced motion, in place of "full": the wordmark and the line, still, then a fade
 */
export type IntroVariant = "full" | "quick" | "calm";

/** localStorage: when the full (or calm) intro last started, in ms (index.html reads it). Written in every INTRO_MODE */
export const INTRO_SEEN_KEY = "ichi:intro-seen";

/**
 * The stroke (一), standing up in the 1's own place: the stem's width, the 1's full
 * height, no flag. Two overlapping pieces — they read as one bar — because the 1
 * is two shapes: the upper piece becomes its dot, the lower one its stem and flag.
 */
const STROKE = "M10.5 0H31.6V24H10.5ZM10.5 20H31.6V100H10.5V43.7H10.5Z";

const [, , viewWidth, viewHeight] = INTRO_VIEWBOX.split(" ").map(Number);
const STROKE_CENTER = { x: 21.05, y: 50 };
/** the middle of the art, which critical.css puts in the middle of the screen */
export const ART_CENTER = { x: viewWidth / 2, y: viewHeight / 2 };
/** from the art's middle back to the 1's place in the wordmark */
export const ONE_HOME = { x: STROKE_CENTER.x - ART_CENTER.x, y: STROKE_CENTER.y - ART_CENTER.y };

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * Inner markup of the intro art <svg> (no outer tag): the stroke and the wordmark.
 * critical.css shows the stroke in "full" and the wordmark in every other case.
 * Animation hooks:
 *   .intro-draw        the stroke draws in (CSS, on the boot screen only)
 *   .intro-turn        turns and moves it (GSAP). At rest the stroke lies flat in the
 *                      art's middle: the fixed transform inside does that, so GSAP
 *                      starts from zero and ends at 90° and ONE_HOME
 *   .intro-stroke      its path, morphed into the 1
 *   .wordmark-letter   each glyph, data-letter = one, c, h, i
 */
export function introArtInner(): string {
  const { x, y } = STROKE_CENTER;
  const flat = `translate(${ART_CENTER.x - x} ${ART_CENTER.y - y}) rotate(-90 ${x} ${y})`;
  const letters = WORDMARK_LETTERS.map(
    (glyph, i) => `<path class="wordmark-letter" data-letter="${glyph.id}" data-index="${i}" d="${glyph.d}"/>`,
  ).join("");
  return (
    `<g class="intro-draw"><g class="intro-turn"><path class="intro-stroke" transform="${flat}" d="${STROKE}"/></g></g>` +
    `<g class="wordmark-letters">${letters}</g>`
  );
}

/**
 * The static boot screen for index.html: the intro's first frame, plus the
 * essentials as plain links. Without JavaScript (or if the app fails to load)
 * the `no-js` styles in critical.css turn it into a small readable page
 * instead of an overlay, so nobody is trapped behind it.
 */
export function bootScreenHtml(): string {
  return (
    `<div id="boot" class="intro">` +
    `<div class="intro-main">` +
    `<svg class="intro-art" xmlns="http://www.w3.org/2000/svg" viewBox="${INTRO_VIEWBOX}" role="img" aria-label="${escapeHtml(site.name)}" focusable="false">` +
    introArtInner() +
    `</svg>` +
    `<p class="intro-line">${escapeHtml(brandLines.slogan)}</p>` +
    `</div>` +
    `<div class="boot-fallback">` +
    `<p>${escapeHtml(openingHours.label)}</p>` +
    `<p>${escapeHtml(address)}</p>` +
    `<ul>` +
    `<li><a href="${escapeHtml(fullMenuUrl)}">Menu</a></li>` +
    `<li><a href="${escapeHtml(mapsUrl)}">Map</a></li>` +
    `<li><a href="${escapeHtml(linksUrl)}">All links</a></li>` +
    `</ul>` +
    `</div>` +
    `</div>`
  );
}
