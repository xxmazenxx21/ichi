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

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * Inner markup of the intro art <svg> (no outer tag): the wordmark, "unlit".
 * Animation hook: .wordmark-letter, one per letter.
 * TODO(ichi): the intro's own art goes here (see brand/brand.md for ideas).
 */
export function introArtInner(): string {
  const letters = WORDMARK_LETTERS.map(
    (glyph, i) =>
      `<path class="wordmark-letter" data-letter="${glyph.char}" data-index="${i}" d="${glyph.d}"/>`,
  ).join("");
  return `<g class="wordmark-letters">${letters}</g>`;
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
    // the same word spans SplitText makes in the React intro (intro.tsx: playFull),
    // so both lines shape identically: plain text vs spans differs by ~1/64 px
    `<p class="intro-line">${brandLines.intro
      .split(" ")
      .map((word) => `<span class="intro-word">${escapeHtml(word)}</span>`)
      .join(" ")}</p>` +
    `</div>` +
    `<div class="intro-cta"></div>` +
    `<div class="boot-fallback">` +
    `<p>${escapeHtml(openingHours.label)}</p>` +
    `<p>${escapeHtml(address)}</p>` +
    `<ul>` +
    `<li><a href="${escapeHtml(fullMenuUrl)}">Link label one</a></li>` +
    `<li><a href="${escapeHtml(mapsUrl)}">Link label two</a></li>` +
    `<li><a href="${escapeHtml(linksUrl)}">Link label three</a></li>` +
    `</ul>` +
    `</div>` +
    `</div>`
  );
}
