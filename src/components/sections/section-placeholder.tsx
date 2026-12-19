import type { ReactNode } from "react";

import { cx } from "@/lib/utils";

export type SectionTone = "day" | "navy" | "night";

type SectionPlaceholderProps = {
  id: string;
  /** the scene's working name from the storyboard (CLAUDE.md §8) */
  name: string;
  tone?: SectionTone;
  /** false when the section's real heading lives in children (e.g. the hero's h1 wordmark) */
  nameIsHeading?: boolean;
  /** extra visual-check content; still clearly not the real scene */
  children?: ReactNode;
  className?: string;
};

const toneClass: Record<SectionTone, string> = {
  day: "bg-background text-foreground",
  navy: "bg-navy text-cream",
  night: "dark bg-background text-foreground",
};

/**
 * A full-viewport stand-in for a scene that is not built yet.
 * It must read as a placeholder at a glance — never as real content.
 * The name repeats vertically on the inline-start edge.
 */
export function SectionPlaceholder({
  id,
  name,
  tone = "day",
  nameIsHeading = true,
  children,
  className,
}: SectionPlaceholderProps) {
  const headingId = `${id}-heading`;
  const Name = nameIsHeading ? "h2" : "p";
  return (
    <section
      id={id}
      aria-labelledby={headingId}
      data-placeholder
      className={cx(
        "relative isolate flex min-h-svh flex-col justify-center gap-8 py-16 ps-16 pe-6 sm:ps-24 sm:pe-12",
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
        <span className="writing-vertical rotate-180 font-display text-2xl sm:text-4xl">
          {name}
        </span>
      </span>

      <div className="flex flex-col items-start gap-3">
        <Name id={headingId} className="font-display text-5xl leading-none sm:text-7xl">
          {name}
        </Name>
        <p className="rounded-full border border-dashed border-current px-3 py-1 text-sm">
          Section subtitle placeholder
        </p>
        <p className="max-w-prose">
          Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore.
        </p>
      </div>

      {children}
    </section>
  );
}
