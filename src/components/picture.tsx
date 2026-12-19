import type { ComponentProps } from "react";

import type { ImageVariant } from "@/data/image-manifest";

export type PictureProps = Omit<
  ComponentProps<"img">,
  "src" | "srcSet" | "width" | "height" | "alt" | "sizes" | "loading" | "fetchPriority"
> & {
  /** public folder, e.g. "/assets/products" */
  dir: string;
  /** file stem, e.g. "rose-cloud-matcha" → rose-cloud-matcha-480.avif */
  name: string;
  /** from src/data/image-manifest.ts, smallest first */
  variants: readonly ImageVariant[];
  alt: string;
  /** the slot width — tell the browser how wide it renders, e.g. "(min-width: 768px) 240px, 45vw" */
  sizes: string;
  /** above-the-fold hero only: eager + high fetch priority. Everything else stays lazy. */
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
