import { MotionConfig } from "motion/react";
import { useCallback, useEffect, useState } from "react";

import { Footer } from "@/components/sections/footer";
import { Giraffe } from "@/components/sections/giraffe";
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
  // users expect — the first scene's heading
  useEffect(() => {
    if (introOpen) return;
    // the 3D starts here, not under the intro: parsing it and compiling its shaders
    // would drop frames there, and the matching poster covers until it is live
    requestStage();
    revealHero(); // a no-op after the intro's own hand-off; a safety net if it could not
    ScrollTrigger.refresh();
    const target =
      document.getElementById("giraffe-heading") ?? document.querySelector<HTMLElement>("main");
    target?.focus({ preventScroll: true });
    // the giraffe and the hero follow the phone's tilt, except under reduced motion (cafe-motion §10)
    if (window.matchMedia(media.reduced).matches) return;
    const cleanups = ["giraffe", "hero"].flatMap((id) => {
      const surface = document.getElementById(id);
      return surface ? [askTiltPermission(surface)] : [];
    });
    return () => cleanups.forEach((cleanup) => cleanup());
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
          <Giraffe />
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
