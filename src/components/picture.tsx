import type { ComponentProps } from "react";

/** one size of an image that really exists in public/ */
export type ImageVariant = { width: number; height: number };

export type PictureProps = Omit<
  ComponentProps<"img">,
  "src" | "srcSet" | "width" | "height" | "alt" | "sizes" | "loading" | "fetchPriority"
> & {
  /** public folder, e.g. "/assets/drinks" */
  dir: string;
  /** file stem, e.g. "iced-matcha" → iced-matcha-480.avif */
  name: string;
  /** smallest first (src/data/drink-stills.ts) */
  variants: readonly ImageVariant[];
  alt: string;
  /** the slot width — tell the browser how wide it renders, e.g. "(min-width: 768px) 240px, 45vw" */
  sizes: string;
  /** above the fold only: eager + high fetch priority. Everything else stays lazy. */
  priority?: boolean;
  pictureClassName?: string;
};

/** <picture> with AVIF then WebP, honest srcset widths and intrinsic width/height (no CLS). */
export function Picture({
  dir,
  name,
  variants,
  alt,
  sizes,
  priority = false,
  pictureClassName,
  ...img
}: PictureProps) {
  const srcSet = (ext: "avif" | "webp") =>
    variants.map((v) => `${dir}/${name}-${v.width}.${ext} ${v.width}w`).join(", ");
  const base = variants[0];
  const largest = variants[variants.length - 1];

  return (
    <picture className={pictureClassName}>
      <source type="image/avif" srcSet={srcSet("avif")} sizes={sizes} />
      <source type="image/webp" srcSet={srcSet("webp")} sizes={sizes} />
      <img
        src={`${dir}/${name}-${largest.width}.webp`}
        width={base.width}
        height={base.height}
        alt={alt}
        loading={priority ? "eager" : "lazy"}
        fetchPriority={priority ? "high" : "auto"}
        decoding={priority ? "sync" : "async"}
        {...img}
      />
    </picture>
  );
}
