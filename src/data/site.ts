// Facts about ichi that the page may use (CLAUDE.md §5 and §7).
// The brand lines are real (brand/brand.md §6). The address, the hours and the
// links are placeholders: TODO(ichi): get them from the café — never invent facts.

export const address = "Street address, District, City, Country";

export const openingHours = {
  opens: "0:00 AM",
  closes: "0:00 PM",
  label: "0:00 AM – 0:00 PM",
} as const;

/** where "all links" goes (social profiles) */
export const linksUrl = "#";

/** the menu on its own: no intro, no 3D (menu.html); the tables' QR codes open it */
export const fullMenuUrl = "/menu";

// TODO(ichi): the Google Maps link of the café
export const mapsUrl = "#";

/** the brand's own lines, verbatim (Instagram, cups): never edit them or add invented ones here */
export const brandLines = {
  /** the bio and the cups */
  slogan: "(COFFEE) COSTS LESS THAN THERAPY.",
  /** the "vivid" campaign */
  hero: "Make it vivid.",
  /** one line in two halves */
  visit: ["You think you\u2019re stopping for coffee.", "That\u2019s never the whole story."],
} as const;

export const site = {
  name: "ichi",
  address,
  openingHours,
  linksUrl,
  fullMenuUrl,
  mapsUrl,
  brandLines,
} as const;
