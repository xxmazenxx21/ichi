// Facts about ichi that the page may use (CLAUDE.md §5 and §7).
// Every value is a neutral placeholder until the client confirms the real one.
// TODO(ichi): fill in from brand/brand.md and the client — never invent facts.

export const address = "Street address, District, City, Country";

export const openingHours = {
  opens: "0:00 AM",
  closes: "0:00 PM",
  label: "0:00 AM – 0:00 PM",
} as const;

/** where "all links" goes (social profiles) */
export const linksUrl = "#";

export const fullMenuUrl = "#";

// TODO(ichi): the Google Maps link of the café
export const mapsUrl = "#";

/** the brand's own lines — once real, use them verbatim and never invent new slogans */
export const brandLines = {
  intro: "Intro line lorem ipsum dolor?",
  hero: "Hero subtitle goes here",
  footer: "Footer call to action",
} as const;

export const site = {
  name: "ichi",
  descriptor: "Logo descriptor",
  address,
  openingHours,
  linksUrl,
  fullMenuUrl,
  mapsUrl,
  brandLines,
} as const;
