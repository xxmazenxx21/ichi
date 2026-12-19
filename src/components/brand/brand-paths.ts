// The ichi wordmark, one path per letter in reading order, and the arrow.
// TODO(ichi): replace with official vector. The café has not sent it yet, so this
// is our own drawing after brand/brand.md §3: heavy geometric letters, square dots,
// a flag at the top of each "i" so it reads as a "1", flat ends on the "c" and a
// squared shoulder on the "h". It is not traced from the logo: proportions are
// approximate. Keep the same exports when the real file lands.

export type BrandGlyph = { char: string; d: string };

/** viewBox of the wordmark: x-height from y = 32 to the baseline at y = 100 */
export const WORDMARK_VIEWBOX = "0 0 240 100";
export const ARROW_VIEWBOX = "0 0 250 100";

/** the "i" that reads as a "1" (the favicon draws the same shape) */
const letterI = (x: number) => `M${x + 13} 0H${x + 38}V25H${x + 13}ZM${x + 21} 32H${x + 38}V100H${x + 13}V56L${x} 61V42Z`;

export const WORDMARK_LETTERS: readonly BrandGlyph[] = [
  { char: "i", d: letterI(0) },
  { char: "c", d: "M112.7 56A34 34 0 1 0 112.7 76H80A10 10 0 0 1 80 56Z" },
  { char: "h", d: "M124 0H149V32H172A20 20 0 0 1 192 52V100H167V62A7 7 0 0 0 160 55H156A7 7 0 0 0 149 62V100H124Z" },
  { char: "i", d: letterI(202) },
];

/** [0] the stroke, [1] the arrow head */
export const ARROW_PATHS: readonly string[] = [
  "M10 46H214V54H10Z",
  "M204 24L240 50L204 76L198 69L225 50L198 31Z",
];
