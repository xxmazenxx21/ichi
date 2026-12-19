async (page) => {
  // Capture the pour's three reduced-motion / no-WebGL stills from the real
  // render (`source-assets/pour/stills` holds gray placeholders until then). Not run by npm: it is a Playwright
  // function — run it with Playwright MCP's `browser_run_code` (`filename`: this file) or call it
  // with any Playwright `page` — against the dev server (it needs `?still`,
  // which only the dev build reads: no vignette, no grain).
  //
  //   1. npm run dev  (note the port, e.g. 5173)
  //   2. run this with BASE set to that origin
  //   3. npm run pour:stills  (PNG originals → small AVIF + WebP in public/assets/pour/stills/)
  //
  // Moments (svh into the pour, src/lib/pour-plan.ts): chosen between the beats'
  // word windows, so no 3D word is in the frame (the fallbacks set the DOM words
  // over the stills): the ice settled, the milk poured, the espresso marbled.
  // Phone stills are 720×1280, desktop 1600×900 (the 3D frames by aspect only).

  const BASE = "http://localhost:5173"; // (Vite listens on localhost, which can be IPv6 only: not 127.0.0.1)
  const OUT = "source-assets/pour/stills";
  const STILLS = { ice: 203, milk: 321, espresso: 516 };
  const SIZES = { phone: [720, 1280], desktop: [1600, 900] };
  for (const [size, [width, height]] of Object.entries(SIZES)) {
    await page.setViewportSize({ width, height });
    await page.goto(`${BASE}/?quality=high&still`);
    await page.waitForTimeout(2500);
    await page.keyboard.press("Escape"); // the intro's hidden shortcut to its end state
    await page.waitForTimeout(3500);
    // only the canvas: every DOM layer (words, scrim, toggles) and the scrollbar hidden
    await page.addStyleTag({
      content:
        "html { scrollbar-width: none; } body * { visibility: hidden !important; } canvas { visibility: visible !important; }",
    });
    for (const [beat, s] of Object.entries(STILLS)) {
      await page.evaluate((s) => {
        const pour = document.getElementById("pour");
        const top = pour.getBoundingClientRect().top + window.scrollY;
        window.scrollTo(0, top + (s / 100) * window.innerHeight);
      }, s);
      await page.waitForTimeout(2500); // the scrub settles
      await page.screenshot({ path: `${OUT}/${beat}-${size}.png` });
    }
  }
  return "ok";
}
