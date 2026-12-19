import type { ComponentProps } from "react";

import { site } from "@/data/site";
import { cx } from "@/lib/utils";
import { WORDMARK_LETTERS, WORDMARK_VIEWBOX } from "./brand-paths";

type WordmarkProps = Omit<ComponentProps<"svg">, "viewBox" | "children">;

/**
 * The wordmark, inline, in `currentColor` (white on maroon or maroon on cream —
 * never stretch it: size it with width OR height only, 64 px wide at least).
 *
 * Animation hook (stable, for GSAP DrawSVG / staggers):
 *   .wordmark-letter   each letter, in reading order, with data-letter (one, c, h, i) and data-index
 */
export function Wordmark({ className, ...props }: WordmarkProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={WORDMARK_VIEWBOX}
      fill="currentColor"
      role="img"
      aria-label={site.name}
      focusable="false"
      className={cx("wordmark block h-auto", className)}
      {...props}
    >
      <g className="wordmark-letters">
        {WORDMARK_LETTERS.map((glyph, i) => (
          <path key={i} className="wordmark-letter" data-letter={glyph.id} data-index={i} d={glyph.d} />
        ))}
      </g>
    </svg>
  );
}
