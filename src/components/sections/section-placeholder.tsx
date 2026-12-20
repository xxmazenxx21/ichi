import type { ReactNode } from "react";

import { cx } from "@/lib/utils";

export type SectionTone = "day" | "maroon" | "night";

type SectionPlaceholderProps = {
  id: string;
  /** the scene's short name, in the brand's brackets: "(menu)". Decorative, on the inline-start edge */
  name: string;
  title: ReactNode;
  /** one or two short lines under the title */
  copy: ReactNode;
  tone?: SectionTone;
  children?: ReactNode;
  className?: string;
};

const toneClass: Record<SectionTone, string> = {
  day: "bg-background text-foreground",
  maroon: "bg-maroon text-cream",
  night: "dark bg-background text-foreground",
};

/**
 * A plain full-viewport layout for a scene that is not built yet (CLAUDE.md §8).
 * The copy and the colours are ichi's; the layout is a stand-in.
 */
export function SectionPlaceholder({ id, name, title, copy, tone = "day", children, className }: SectionPlaceholderProps) {
  const headingId = `${id}-heading`;
  return (
    <section
      id={id}
      aria-labelledby={headingId}
      data-placeholder
      className={cx(
        "relative isolate flex min-h-svh flex-col justify-center gap-12 py-16 ps-16 pe-6 sm:ps-24 sm:pe-12",
        toneClass[tone],
        className,
      )}
    >
      {/* positioned in the page's writing mode; only the inner text turns vertical
          (logical insets on a vertical-mode element would resolve against its own axes) */}
      <span
        aria-hidden
        className="absolute inset-y-0 start-3 flex items-center opacity-25 select-none sm:start-6"
      >
        <span className="writing-vertical rotate-180 text-2xl font-bold sm:text-4xl">{name}</span>
      </span>

      <div className="flex flex-col items-start gap-6">
        <h2
          id={headingId}
          className={cx(
            "max-w-[14em] text-4xl leading-[1.12] font-bold tracking-tight text-balance sm:text-6xl lg:text-7xl",
            tone === "day" && "text-maroon",
          )}
        >
          {title}
        </h2>
        <p className="max-w-[34ch] text-lg leading-relaxed text-pretty sm:text-xl">{copy}</p>
      </div>

      {children}
    </section>
  );
}
