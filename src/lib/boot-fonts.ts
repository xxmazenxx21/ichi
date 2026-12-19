// Fonts the intro's ring waits for (boot-tasks.ts), shared with the build
// (scripts/vite-plugin-boot-screen.ts) — keep this file free of imports.
//
// System fonts today, so nothing is downloaded and both tasks settle at once.
// TODO(ichi): name the real families here when they are added.
//
// Rule (measured on Slow 4G for the first version of this page): do not
// preload the body font. The intro's button waits for the main JS, and every
// byte fetched before it delays it — and FCP, since the CSS shares the same
// pipe. A 36 KB face preloaded made the button ~0.2 s later and FCP ~0.1 s
// later; requested with the main JS it still landed ~0.8 s before the button.
//
// Preload a family here (the plugin then adds <link rel="preload" as="font">
// with the URL the built CSS really uses) only if it ever becomes the last
// thing the button waits for — and measure again.

/** the display face: the intro line, headings, the pour's words */
export const DISPLAY_FONT_FAMILY = "system-ui";

/** the body face: the hero's text */
export const BODY_FONT_FAMILY = "system-ui";

/** ring fonts to preload from index.html — empty on purpose, see above */
export const PRELOADED_RING_FONTS: readonly string[] = [];
