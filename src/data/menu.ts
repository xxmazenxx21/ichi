// The single source of truth for every menu item the page shows (CLAUDE.md §7).
// The full menu is reached through site.fullMenuUrl.
// Real today: the drinks and beans named in brand/brand.md §7. The café has not sent
// its menu, so there are no prices, and items marked `placeholder` only hold a slot.
// TODO(ichi): the full menu with prices and names from the café; never invent items,
// prices, descriptions or ingredients here.

import type { DrinkModel } from "./drink-models";
import type { ProductImageSlug } from "./image-manifest";

export const categories = [
  "Iced",
  "Matcha",
  "Espresso",
  "Filter",
  "Hot",
  "Beans",
  "Category two", // the pour's placeholder drink only (item-05)
] as const;

export type Category = (typeof categories)[number];

/** the four tabs of the menu teaser. TODO(ichi): confirm the groups with the café */
export const teaserCategories = ["Iced", "Matcha", "Espresso", "Filter"] as const satisfies readonly Category[];

/**
 * teaser    — a card in the menu teaser tabs
 * hidden    — the 5th card revealed by the lens / long-press (a find on our page,
 *             never presented as a secret item of the café)
 * pour      — the drink poured in the pour scene
 */
export type Role = "teaser" | "hidden" | "pour";

/**
 * A signature drink (scene 2, 一 二 三). To swap one, move this block to another item, or
 * change its `model`: the page follows, no code changes. One item per kanji.
 */
export type Featured = {
  /** which one it is: 1 = 一 ichi, 2 = 二 ni, 3 = 三 san. Its strokes build the drink */
  kanji: 1 | 2 | 3;
  /** the cup and what is in it (src/data/drink-models.ts) */
  model: DrinkModel;
  /** our own line, in the voice of brand/brand.md §6: short, one joke at most, no claims */
  line: string;
};

export type MenuItem = {
  slug: string;
  /** as the menu writes it */
  name: string;
  /** egp; null until the café confirms it (the page then shows no price) */
  price: number | null;
  category: Category;
  roles: readonly Role[];
  /** a file set in public/assets/products, or null when the menu has no photo */
  image: ProductImageSlug | null;
  featured?: Featured;
  /** holds a slot until the real item is known; not a real menu item */
  placeholder?: true;
};

export const menu = [
  // the signature drinks, named by the project owner. TODO(ichi): confirm the names and prices with the café
  {
    slug: "hot-chocolate", name: "Hot chocolate", price: null, category: "Hot", roles: [], image: null,
    featured: { kanji: 1, model: "hot-chocolate", line: "Marshmallows on top. No further questions." },
  },
  {
    slug: "iced-rose-latte", name: "Iced rose latte", price: null, category: "Iced", roles: [], image: null,
    featured: { kanji: 2, model: "iced-rose", line: "Latte below. Rose on top. Feelings, sorted." },
  },

  // iced
  { slug: "item-01", name: "Iced latte", price: null, category: "Iced", roles: ["teaser"], image: "item-01" },
  { slug: "item-02", name: "Iced coffee", price: null, category: "Iced", roles: ["teaser"], image: "item-02" },
  { slug: "item-03", name: "(item to come)", price: null, category: "Iced", roles: ["teaser"], image: "item-03", placeholder: true },
  { slug: "item-04", name: "(item to come)", price: null, category: "Iced", roles: ["teaser"], image: "item-04", placeholder: true },

  // the pour's drink: neutral on purpose, like the pour itself. TODO(ichi): goes with the new scene
  { slug: "item-05", name: "Item name 05", price: 0, category: "Category two", roles: ["pour"], image: "item-05", placeholder: true },

  // matcha
  {
    slug: "item-06", name: "Iced matcha", price: null, category: "Matcha", roles: ["teaser"], image: "item-06",
    featured: { kanji: 3, model: "iced-matcha", line: "Green on top. Calm underneath." },
  },
  { slug: "item-07", name: "Iced matcha, croissant cone", price: null, category: "Matcha", roles: ["teaser"], image: "item-07" },
  { slug: "item-08", name: "(item to come)", price: null, category: "Matcha", roles: ["teaser"], image: "item-08", placeholder: true },
  { slug: "item-09", name: "(item to come)", price: null, category: "Matcha", roles: ["teaser"], image: "item-09", placeholder: true },

  // espresso
  { slug: "item-10", name: "Espresso", price: null, category: "Espresso", roles: ["teaser"], image: "item-10" },
  { slug: "item-11", name: "(item to come)", price: null, category: "Espresso", roles: ["teaser"], image: "item-11", placeholder: true },
  { slug: "item-12", name: "(item to come)", price: null, category: "Espresso", roles: ["teaser"], image: "item-12", placeholder: true },
  { slug: "item-13", name: "(item to come)", price: null, category: "Espresso", roles: ["teaser"], image: "item-13", placeholder: true },

  // filter
  { slug: "item-14", name: "Pour-over", price: null, category: "Filter", roles: ["teaser"], image: "item-14" },
  { slug: "item-15", name: "(item to come)", price: null, category: "Filter", roles: ["teaser"], image: "item-15", placeholder: true },
  { slug: "item-16", name: "(item to come)", price: null, category: "Filter", roles: ["teaser"], image: "item-16", placeholder: true },
  { slug: "item-17", name: "(item to come)", price: null, category: "Filter", roles: ["teaser"], image: "item-17", placeholder: true },

  // beans: the origin card on the grinder
  { slug: "item-18", name: "Ethiopia Guji / Hambela", price: null, category: "Beans", roles: ["hidden"], image: null },
] as const satisfies readonly MenuItem[];

export type MenuSlug = (typeof menu)[number]["slug"];

export const withRole = (role: Role): MenuItem[] =>
  menu.filter((item: MenuItem) => item.roles.includes(role));

export const inCategory = (category: Category, role: Role = "teaser"): MenuItem[] =>
  withRole(role).filter((item) => item.category === category);

export type FeaturedItem = MenuItem & { featured: Featured };

/** the signature drinks, in kanji order */
export const featuredDrinks: readonly FeaturedItem[] = (menu as readonly MenuItem[])
  .filter((item): item is FeaturedItem => item.featured !== undefined)
  .sort((a, b) => a.featured.kanji - b.featured.kanji);

export const getItem = (slug: MenuSlug): MenuItem =>
  menu.find((item) => item.slug === slug) as MenuItem;

// TODO(ichi): drop minimumIntegerDigits with the first real price (it only makes the placeholder read "000")
const priceFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0, minimumIntegerDigits: 3 });

/** "1,000 egp" — the space is a no-break space so the price never splits */
export const formatPrice = (price: number | null): string =>
  price === null ? "" : `${priceFormat.format(price)}\u00a0egp`;
