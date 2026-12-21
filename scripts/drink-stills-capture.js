async (page) => {
  // Capture the signature drinks' stills (reduced motion, no WebGL) from their real 3D, on a clear
  // background. Not run by npm: it is a Playwright function, run against the dev server (it needs
  // `?snap=off`, which only the dev build reads).
  //
  //   1. npm run dev  (note the port)
  //   2. run this with BASE set to that origin, in a page with deviceScaleFactor 2
  //   3. npm run drinks:stills  (PNG originals → AVIF + WebP in public/assets/drinks, and the manifest)

  const BASE = "http://localhost:5173";
  const OUT = "source-assets/drinks";
  // big enough for a cup over 800 px wide, the largest still (the giraffe's and the ring's fallback)
  await page.setViewportSize({ width: 2090, height: 1440 });
  await page.goto(`${BASE}/?quality=high&snap=off&monitor=off`);
  await page.waitForSelector("#signature");
  await page.waitForTimeout(400);
  await page.keyboard.press("Escape"); // skips the intro
  await page.waitForFunction(() => document.querySelector("#signature")?.dataset.drinks === "live", null, { timeout: 60000 });
  await page.waitForLoadState("networkidle");
  await page.addStyleTag({
    content:
      "html, body { background: transparent !important; scrollbar-width: none; } body *, body *::after { visibility: hidden !important; } canvas { visibility: visible !important; }",
  });
  // the three stand side by side, level and with their lids on, as soon as they have risen
  const clips = await page.evaluate(async () => {
    const url = performance.getEntriesByType("resource").map((r) => r.name).filter((n) => n.includes("/lib/drinks-plan.ts")).pop();
    const menu = performance.getEntriesByType("resource").map((r) => r.name).filter((n) => n.includes("/data/menu.ts")).pop();
    const [{ beats, cupAt, drinksView, projectDrink, shotAt, AIM }, { featuredDrinks }] = await Promise.all([import(url), import(menu)]);
    const s = beats.settle.from;
    const section = document.querySelector("#signature");
    const svh = section.querySelector(".drinks-fold").clientHeight / 100;
    window.scrollTo({ top: section.getBoundingClientRect().top + window.scrollY + s * svh, behavior: "instant" });
    while (Math.abs(drinksView.s - s) > 0.1) await new Promise(requestAnimationFrame);
    const shot = shotAt(s, drinksView.size, {});
    return featuredDrinks.map((d, i) => {
      const at = { x: 0, y: 0 };
      const { x, y, z } = cupAt(i, s, 0, shot, drinksView.size, {});
      const height = projectDrink(shot, x, y + AIM, z, at) * 14.6;
      return { model: d.featured.model, clip: { x: at.x - height * 0.4, y: at.y - height / 2, width: height * 0.8, height } };
    });
  });
  for (const { model, clip } of clips) await page.screenshot({ path: `${OUT}/${model}.png`, omitBackground: true, clip });
  return "ok";
}
