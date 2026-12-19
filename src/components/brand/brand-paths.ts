// Placeholder brand marks: block letters "logo", a row of squares for the
// descriptor, and a plain arrow. One path per letter, in reading order.
// TODO(ichi): replace with the client's vector logo (brand/brand.md) — same
// exports, one <path> per letter, never rebuilt from a font.

export type BrandGlyph = { char: string; d: string };

/** viewBox of the wordmark alone, and with the descriptor underneath */
export const WORDMARK_VIEWBOX = "0 0 400 76";
export const WORDMARK_DESCRIPTOR_VIEWBOX = "0 0 400 124";
export const ARROW_VIEWBOX = "0 0 250 100";

export const WORDMARK_LETTERS: readonly BrandGlyph[] = [
  { char: "l", d: "M0 0H20V56H88V76H0Z" },
  { char: "o", d: "M104 0H192V76H104ZM124 20V56H172V20Z" },
  { char: "g", d: "M208 0H296V20H228V56H276V48H252V32H296V76H208Z" },
  { char: "o", d: "M312 0H400V76H312ZM332 20V56H380V20Z" },
];

export const DESCRIPTOR_LETTERS: readonly BrandGlyph[] = [
  { char: "1", d: "M72 100H90V118H72Z" },
  { char: "2", d: "M98 100H116V118H98Z" },
  { char: "3", d: "M124 100H142V118H124Z" },
  { char: "4", d: "M150 100H168V118H150Z" },
  { char: "5", d: "M176 100H194V118H176Z" },
  { char: "6", d: "M202 100H220V118H202Z" },
  { char: "7", d: "M228 100H246V118H228Z" },
  { char: "8", d: "M254 100H272V118H254Z" },
  { char: "9", d: "M280 100H298V118H280Z" },
  { char: "10", d: "M306 100H324V118H306Z" },
];

/** [0] the stroke, [1] the arrow head */
export const ARROW_PATHS: readonly string[] = [
  "M10 46H214V54H10Z",
  "M204 24L240 50L204 76L198 69L225 50L198 31Z",
];
