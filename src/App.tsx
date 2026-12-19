import { MotionConfig } from "motion/react";
import { useCallback, useEffect, useState } from "react";

import { Footer } from "@/components/sections/footer";
import { Hero } from "@/components/sections/hero";
import { Intro } from "@/components/sections/intro";
import { MenuTeaser } from "@/components/sections/menu-teaser";
import { Pour } from "@/components/sections/pour";
import { Signature } from "@/components/sections/signature";
import { Story } from "@/components/sections/story";
import { Visit } from "@/components/sections/visit";
import { StageHost } from "@/components/stage-host";
import { askTiltPermission } from "@/lib/device-tilt";
import { ScrollTrigger } from "@/lib/gsap";
import { media } from "@/lib/motion-tokens";
import { SmoothScroll } from "@/lib/smooth-scroll";
import { requestStage, revealHero } from "@/lib/stage";

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <SmoothScroll>
        <Page />
      </SmoothScroll>
    </MotionConfig>
  );
}

function Page() {
  const [introOpen, setIntroOpen] = useState(true);
  const closeIntro = useCallback(() => setIntroOpen(false), []);

  // c · the overlay has left the DOM (and unlocked scrolling on its way out):
  // re-measure scroll scenes, and continue where keyboard and screen-reader
  // users expect — the hero's heading
  useEffect(() => {
    if (introOpen) return;
    // the 3D starts here, not under the intro: parsing it and compiling its shaders
    // would drop frames there, and the matching poster covers until it is live
    requestStage();
    revealHero(); // a no-op after the intro's own hand-off; a safety net if it could not
    ScrollTrigger.refresh();
    const target =
      document.querySelector<HTMLElement>("main h1[tabindex]") ?? document.querySelector<HTMLElement>("main");
    target?.focus({ preventScroll: true });
    // the hero follows the phone's tilt, except under reduced motion (cafe-motion §10)
    const hero = document.getElementById("hero");
    if (!hero || window.matchMedia(media.reduced).matches) return;
    return askTiltPermission(hero);
  }, [introOpen]);

  return (
    <>
      {/* the page's one WebGL canvas, fixed behind everything; a lazy chunk */}
      <StageHost />
      {introOpen ? <Intro onClose={closeIntro} /> : null}
      {/* while the intro is open the page behind it is out of reach: no focus, not in the a11y tree */}
      <div inert={introOpen}>
        <a
          href="#menu"
          className="sr-only z-50 rounded-full bg-primary px-4 py-2 text-primary-foreground focus:not-sr-only focus:fixed focus:start-4 focus:top-4"
        >
          skip to the menu
        </a>
        <main tabIndex={-1}>
          <Hero />
          <Pour introDone={!introOpen} />
          <Story />
          <Signature />
          <MenuTeaser />
          <Visit />
        </main>
        <Footer />
      </div>
    </>
  );
}
