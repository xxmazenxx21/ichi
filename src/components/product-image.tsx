import { productImages, type ProductImageSlug } from "@/data/image-manifest";
import { Picture, type PictureProps } from "./picture";

type ProductImageProps = Omit<PictureProps, "dir" | "name" | "variants" | "alt" | "sizes"> & {
  slug: ProductImageSlug;
  /** the item name as printed — it is the alt text */
  name: string;
  /** default fits a two-column phone grid and a ~240 px desktop card */
  sizes?: string;
};

/** A product cut-out (transparent background), lazy by default. */
export function ProductImage({
  slug,
  name,
  sizes = "(min-width: 1024px) 240px, (min-width: 640px) 30vw, 45vw",
  ...props
}: ProductImageProps) {
  return (
    <Picture
      dir="/assets/products"
      name={slug}
      variants={productImages[slug]}
      alt={name}
      sizes={sizes}
      {...props}
    />
  );
}
