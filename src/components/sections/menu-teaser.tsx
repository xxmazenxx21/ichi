import { ProductImage } from "@/components/product-image";
import { formatPrice, inCategory, teaserCategories } from "@/data/menu";
import { cx } from "@/lib/utils";
import { SectionPlaceholder } from "./section-placeholder";

/**
 * 5 · menu teaser: the 16 teaser items from menu.ts, plain, by category.
 * TODO(ichi): the real menu — tabs, detail dialog/drawer, the hidden card.
 */
export function MenuTeaser() {
  return (
    <SectionPlaceholder
      id="menu"
      name="(menu)"
      title="Pick your session."
      copy="Iced, matcha, espresso, filter. No appointment needed."
    >
      <div className="flex flex-col gap-12">
        {teaserCategories.map((category) => (
          <div key={category} className="flex flex-col gap-4">
            <h3 className="font-display text-3xl tracking-tight text-maroon">{category}</h3>
            <ul className="grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-4">
              {inCategory(category).map((item) => (
                <li key={item.slug} className="flex flex-col gap-2">
                  <div className="flex aspect-[4/5] items-end justify-center overflow-hidden rounded-2xl bg-cream-deep p-3">
                    {item.image ? (
                      <ProductImage
                        slug={item.image}
                        name={item.name}
                        sizes="(min-width: 640px) 22vw, 42vw"
                        pictureClassName="contents"
                        className="size-full object-contain object-bottom"
                      />
                    ) : null}
                  </div>
                  <p className={cx("font-menu text-sm leading-snug sm:text-base", item.placeholder && "text-muted-foreground")}>{item.name}</p>
                  {item.price === null ? null : (
                    <p className="price text-muted-foreground">{formatPrice(item.price)}</p>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </SectionPlaceholder>
  );
}
