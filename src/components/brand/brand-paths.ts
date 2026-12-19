// The ichi wordmark, one path per glyph in reading order, and the arrow.
// TODO(ichi): replace with the official vector when the café sends it. Until then
// this is brand/logo/ichi-logo.svg, fitted to brand/logo/ichi-logo-source.png (keep
// the two in step). The first glyph is NOT an "i": it is the numeral 1, because
// ichi (一) means "one". Keep the same ids and exports when the real file lands.

export type BrandGlyph = { id: string; d: string };

/** viewBox of the wordmark: the dots' top at y = 0, the baseline at y = 100 (the "c" hangs 1.5 below it) */
export const WORDMARK_VIEWBOX = "0 0 236.8 101.5";
export const ARROW_VIEWBOX = "0 0 250 100";

/** "one" and "i" are the same drawing, 205.2 apart */
export const WORDMARK_LETTERS: readonly BrandGlyph[] = [
  { id: "one", d: "M10.5 0H31.6V18.5H10.5ZM0 26H31.6V100H10.5V43.7H0Z" },
  { id: "c", d: "M119.2 55C116.8 38.3 103.7 24.8 82.7 24.8C62.2 24.8 44.3 40.2 44.3 63.5C44.3 85.9 62 101.5 84.3 101.5C98.6 101.5 110.2 95.2 121.5 91.5L115.8 73.9C111.5 75.2 93.7 82.9 85.7 82.9C74.4 82.9 66 76 66 62.6C66 54.9 70.8 43.5 83.6 43.5C90.9 43.5 96.5 48.4 98.7 55Z" },
  { id: "h", d: "M132.2 1.8H153.3V34.5C158.7 29.9 162.9 24.8 173.8 24.8C189.6 24.8 196.9 36.7 196.9 49.6V100H175.8V57.4C175.8 49.5 171.7 44.8 164.6 44.8C157.4 44.8 153.3 49.5 153.3 57.4V100H132.2Z" },
  { id: "i", d: "M215.7 0H236.8V18.5H215.7ZM205.2 26H236.8V100H215.7V43.7H205.2Z" },
];

/** [0] the stroke, [1] the arrow head */
export const ARROW_PATHS: readonly string[] = [
  "M10 46H214V54H10Z",
  "M204 24L240 50L204 76L198 69L225 50L198 31Z",
];
