// The single source of truth for every menu item the page shows (CLAUDE.md §7).
// The full menu is reached through site.fullMenuUrl.
// TODO(ichi): every item, category and price below is a placeholder. Replace
// them with the client's verified menu; never invent items, prices,
// descriptions or ingredients here.

import type { ProductImageSlug } from "./image-manifest";

export const categories = [
  "Category one",
  "Category two",
  "Category three",
  "Category four",
  "Category five",
  "Category six",
] as const;

export type Category = (typeof categories)[number];

/** the four tabs of the menu teaser, in menu order */
export const teaserCategories = [
  "Category one",
  "Category two",
  "Category three",
  "Category four",
] as const satisfies readonly Category[];

/**
 * teaser    — a card in the menu teaser tabs
 * hidden    — the 5th card revealed by the lens / long-press (a find on our page,
 *             never presented as a secret item of the café)
 * signature — the signature drinks section
 * pour      — the drink poured in the pour scene
 */
export type Role = "teaser" | "hidden" | "signature" | "pour";

export type MenuItem = {
  slug: string;
  /** as the menu writes it */
  name: string;
  /** egp */
  price: number;
  category: Category;
  roles: readonly Role[];
  /** a file set in public/assets/products, or null when the menu has no photo */
  image: ProductImageSlug | null;
};

export const menu = [
  // category one
  { slug: "item-01", name: "Item name 01", price: 0, category: "Category one", roles: ["teaser"], image: "item-01" },
  { slug: "item-02", name: "Item name 02", price: 0, category: "Category one", roles: ["teaser", "signature"], image: "item-02" },
  { slug: "item-03", name: "Item name 03", price: 0, category: "Category one", roles: ["teaser"], image: "item-03" },
  { slug: "item-04", name: "Item name 04", price: 0, category: "Category one", roles: ["teaser"], image: "item-04" },

  // category two
  { slug: "item-05", name: "Item name 05", price: 0, category: "Category two", roles: ["teaser", "pour"], image: "item-05" },
  { slug: "item-06", name: "Item name 06", price: 0, category: "Category two", roles: ["teaser"], image: "item-06" },
  { slug: "item-07", name: "Item name 07", price: 0, category: "Category two", roles: ["teaser"], image: "item-07" },
  { slug: "item-08", name: "Item name 08", price: 0, category: "Category two", roles: ["teaser"], image: "item-08" },

  // category three
  { slug: "item-09", name: "Item name 09", price: 0, category: "Category three", roles: ["teaser", "signature"], image: "item-09" },
  { slug: "item-10", name: "Item name 10", price: 0, category: "Category three", roles: ["teaser", "signature"], image: "item-10" },
  { slug: "item-11", name: "Item name 11", price: 0, category: "Category three", roles: ["teaser"], image: "item-11" },
  { slug: "item-12", name: "Item name 12", price: 0, category: "Category three", roles: ["teaser"], image: "item-12" },

  // category four
  { slug: "item-13", name: "Item name 13", price: 0, category: "Category four", roles: ["teaser", "signature"], image: "item-13" },
  { slug: "item-14", name: "Item name 14", price: 0, category: "Category four", roles: ["teaser"], image: "item-14" },
  { slug: "item-15", name: "Item name 15", price: 0, category: "Category four", roles: ["teaser"], image: "item-15" },
  { slug: "item-16", name: "Item name 16", price: 0, category: "Category four", roles: ["teaser"], image: "item-16" },

  // category five
  { slug: "item-17", name: "Item name 17", price: 0, category: "Category five", roles: ["signature"], image: "item-17" },

  // category six
  { slug: "item-18", name: "Item name 18", price: 0, category: "Category six", roles: ["hidden"], image: null },
] as const satisfies readonly MenuItem[];

export type MenuSlug = (typeof menu)[number]["slug"];

export const withRole = (role: Role): MenuItem[] =>
  menu.filter((item: MenuItem) => item.roles.includes(role));

export const inCategory = (category: Category, role: Role = "teaser"): MenuItem[] =>
  withRole(role).filter((item) => item.category === category);

export const getItem = (slug: MenuSlug): MenuItem =>
  menu.find((item) => item.slug === slug) as MenuItem;

// TODO(ichi): drop minimumIntegerDigits with the first real price (it only makes the placeholder read "000")
const priceFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0, minimumIntegerDigits: 3 });

/** "1,000 egp" — the space is a no-break space so the price never splits */
export const formatPrice = (price: number): string => `${priceFormat.format(price)}\u00a0egp`;
