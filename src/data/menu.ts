// The single source of truth for every menu item the page shows (CLAUDE.md §7).
// One entry per picture in public/assets/menu (scripts/menu-cutouts.py); /menu shows the same list.
//
// TODO(ichi): real prices. Every price below is made up (100–150 EGP) until the café sends its menu.
// TODO(ichi): confirm the names, the groups and which drinks really are the bestsellers.

import type { DrinkModel } from "./drink-models";

/** the shelves, top to bottom; each is numbered with its kanji. `low`: paper cups, which are shorter */
export const categories = [
  { id: "hot", name: "Hot", low: true },
  { id: "iced", name: "Iced", low: false },
  { id: "matcha", name: "Matcha", low: false },
  { id: "mojitos", name: "Mojitos", low: false },
] as const;

export type Category = (typeof categories)[number]["id"];

/**
 * A signature drink (scene 2, 一 二 三). To swap one, move this block to another item, or
 * change its `model`: the page follows, no code changes. One item per kanji.
 */
export type Featured = {
  /** which one it is: 1 = 一 ichi, 2 = 二 ni, 3 = 三 san. Its strokes build the drink */
  kanji: 1 | 2 | 3;
  /** the cup and what is in it (src/data/drink-models.ts) */
  model: DrinkModel;
  /** our own line, in the voice of brand/brand.md §6: short, one joke at most, no claims. Not shown for now */
  line: string;
};

export type MenuItem = {
  /** also the picture: public/assets/menu/<slug>.webp and <slug>@2x.webp */
  slug: string;
  name: string;
  category: Category;
  /** our own line, like `featured.line`. Not on the shelves: they show the name and the price */
  description: string;
  /** EGP */
  price: number;
  /** one per category: bigger, tagged, and first on its shelf */
  bestseller?: true;
  featured?: Featured;
};

export const menu: readonly MenuItem[] = [
  // hot
  { slug: "spanish-latte", name: "Spanish Latte", category: "hot", price: 120, bestseller: true, description: "Sweet, but it won’t talk about it." },
  {
    slug: "hot-chocolate", name: "Hot Chocolate", category: "hot", price: 110, description: "A blanket, in a cup.",
    featured: { kanji: 1, model: "hot-chocolate", line: "Marshmallows on top. No further questions." },
  },
  { slug: "flat-white", name: "Flat White", category: "hot", price: 100, description: "Flat by name. Never by mood." },
  { slug: "tiramisu-latte", name: "Tiramisu Latte", category: "hot", price: 150, description: "Dessert. But you can say it’s coffee." },
  { slug: "salted-caramel-latte", name: "Salted Caramel Latte", category: "hot", price: 140, description: "Sweet. Salty. Self-aware." },
  { slug: "kinder-chocolate", name: "Kinder Chocolate", category: "hot", price: 150, description: "For your inner child. They had a long week." },

  // iced
  { slug: "iced-spanish-latte", name: "Iced Spanish Latte", category: "iced", price: 140, bestseller: true, description: "Same latte. Cooler head." },
  {
    slug: "iced-rose-latte", name: "Iced Rose Latte", category: "iced", price: 140, description: "Someone finally got you flowers.",
    featured: { kanji: 2, model: "iced-rose", line: "Latte below. Rose on top. Feelings, sorted." },
  },
  { slug: "iced-mocha", name: "Iced Mocha", category: "iced", price: 120, description: "Coffee or chocolate? Stop choosing." },
  { slug: "iced-apple-pie-latte", name: "Iced Apple Pie Latte", category: "iced", price: 150, description: "Grandma’s idea. Our ice." },

  // matcha
  {
    slug: "classic-iced-matcha", name: "Classic Iced Matcha", category: "matcha", price: 120, bestseller: true, description: "No notes.",
    featured: { kanji: 3, model: "iced-matcha", line: "Green on top. Calm underneath." },
  },
  { slug: "strawberry-cloud-matcha", name: "Strawberry Cloud Matcha", category: "matcha", price: 150, description: "Head in the clouds. Pink ones." },
  { slug: "mango-cloud-matcha", name: "Mango Cloud Matcha", category: "matcha", price: 150, description: "Summer called. It’s staying over." },
  { slug: "rose-cloud-matcha", name: "Rose Cloud Matcha", category: "matcha", price: 140, description: "Soft on top. Grounded below." },

  // mojitos
  { slug: "passion-fruit-mojito", name: "Passion Fruit Mojito", category: "mojitos", price: 120, bestseller: true, description: "Passion, without the drama." },
  { slug: "blue-citric-mojito", name: "Blue Citric Mojito", category: "mojitos", price: 110, description: "Feeling blue. In a good way." },
  { slug: "blueberry-mojito", name: "Blueberry Mojito", category: "mojitos", price: 110, description: "Small bubbles. Big sigh of relief." },
  { slug: "lavender-mojito", name: "Lavender Mojito", category: "mojitos", price: 120, description: "Breathe in. Sip. Breathe out." },
];

/** a shelf's drinks: the bestseller first, then the order above */
export const inCategory = (category: Category): MenuItem[] =>
  menu
    .filter((item) => item.category === category)
    .sort((a, b) => Number(b.bestseller ?? false) - Number(a.bestseller ?? false));

export type FeaturedItem = MenuItem & { featured: Featured };

/** the signature drinks, in kanji order */
export const featuredDrinks: readonly FeaturedItem[] = menu
  .filter((item): item is FeaturedItem => item.featured !== undefined)
  .sort((a, b) => a.featured.kanji - b.featured.kanji);

/** "140 EGP": a no-break space, so a price never splits */
export const formatPrice = (price: number): string => `${price}\u00a0EGP`;
