// The page's font, shared with the build (scripts/vite-plugin-boot-screen.ts): keep this
// file free of imports.
//
// One family, three files: 700 is inlined in index.html (src/critical.css), so the intro's
// line paints with it at once; 400 is preloaded from the HTML, at low priority; 600 is
// requested with the main JS (boot-tasks.ts).
//
// Preloading costs a little on a slow network, where every byte fetched before the main JS
// delays the intro: keep it to the one weight, and measure before adding to it.

export const FONT_FAMILY = "Inter";

/** the weight index.html preloads; the plugin reads its URL from src/tokens.css or the built CSS */
export const PRELOADED_WEIGHT = 400;
