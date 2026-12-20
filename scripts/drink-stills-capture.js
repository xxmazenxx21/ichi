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
  await page.setViewportSize({ width: 700, height: 1200 });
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
  const drinks = await page.evaluate(async () => {
    const url = (name) => performance.getEntriesByType("resource").map((r) => r.name).filter((n) => n.includes(name)).pop();
    const [{ drinkBlocks }, { featuredDrinks }] = await Promise.all([import(url("/lib/drinks-plan.ts")), import(url("/data/menu.ts"))]);
    return featuredDrinks.map((d, i) => ({ model: d.featured.model, s: drinkBlocks[i].snap }));
  });
  for (const { model, s } of drinks) {
    const clip = await page.evaluate((s) => {
      const section = document.querySelector("#signature");
      const svh = section.querySelector(".drinks-fold").clientHeight / 100;
      window.scrollTo({ top: section.getBoundingClientRect().top + window.scrollY + s * svh, behavior: "instant" });
      const cup = section.querySelector(".drinks-cup").getBoundingClientRect();
      const height = cup.height * 1.12;
      const width = height * 0.8;
      return { x: cup.left + (cup.width - width) / 2, y: section.querySelector(".drinks-cup").offsetTop - cup.height * 0.05, width, height };
    }, s);
    await page.waitForTimeout(3000); // the scrub settles
    await page.screenshot({ path: `${OUT}/${model}.png`, omitBackground: true, clip });
  }
  return "ok";
}
