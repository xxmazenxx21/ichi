import type { ComponentProps } from "react";

import { cx } from "@/lib/utils";
import { ARROW_PATHS, ARROW_VIEWBOX } from "./brand-paths";

type SquiggleArrowProps = Omit<ComponentProps<"svg">, "viewBox" | "children"> & {
  /** give it a label only when the arrow itself carries meaning; decorative by default */
  label?: string;
};

/**
 * The brand's arrow, in `currentColor` (a plain placeholder today).
 * Brand asset (CLAUDE.md §5): never stretch, flip or recolor it outside the brand colors.
 *
 * Animation hooks: .squiggle-arrow-stroke (the stroke) and .squiggle-arrow-head.
 */
export function SquiggleArrow({ label, className, ...props }: SquiggleArrowProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={ARROW_VIEWBOX}
      fill="currentColor"
      focusable="false"
      className={cx("squiggle-arrow block h-auto", className)}
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
      {...props}
    >
      <path className="squiggle-arrow-stroke" d={ARROW_PATHS[0]} />
      <path className="squiggle-arrow-head" d={ARROW_PATHS[1]} />
    </svg>
  );
}
