import { useRef } from "react";

import { Wordmark } from "@/components/brand/wordmark";
import { HERO_SPLIT_MEDIA, heroPoster, posterSrcSet } from "@/data/hero-poster";
import { brandLines } from "@/data/site";
import { gsap, ScrollTrigger, useGSAP } from "@/lib/gsap";
import { scrub } from "@/lib/motion-tokens";
import { scrollState } from "@/lib/scroll-state";
import { useStage } from "@/lib/stage";

const motionOk = "(prefers-reduced-motion: no-preference)";

/**
 * 1 · hero — the client's 3D model on the page's own background.
 *
 * The section is taller than the screen; its stage sticks (CSS sticky, no
 * GSAP pin) for ~1.5 screens of scroll on phones and ~1.8 on wide screens.
 * ScrollTrigger writes that progress to scrollState.hero — the 3D stage reads
 * it with damping (src/three/hero): the camera orbits a little and pushes in
 * on the model, the hand-off to the pour. GSAP scrubs only the DOM type out of
 * the way (a plain fade and slide). TODO(ichi): the hero's own scroll story.
 *
 * The model box (#hero-model) is the shot: the poster is the hero's first
 * frame, and the 3D camera frames the very same box, then fades in over it
 * once it is drawing (data-stage="live").
 * Reduced motion: no pin, no orbit — a still composition.
 */
export function Hero() {
  const sectionRef = useRef<HTMLElement>(null);
  const { status } = useStage();
  const split = heroPoster.split;
  const stack = heroPoster.stack;
  const fallback = stack.variants[stack.variants.length - 1];

  useGSAP(
    () => {
      const section = sectionRef.current;
      if (!section) return;
      const mm = gsap.matchMedia();

      mm.add(
        { split: `${HERO_SPLIT_MEDIA} and ${motionOk}`, stack: `not all and ${HERO_SPLIT_MEDIA}`, motionOk },
        (context) => {
          const { split: isSplit, motionOk: canMove } = context.conditions as Record<string, boolean>;
          if (!canMove) return;

          // ONE writer for the 3D (cafe-motion §1): the sticky stage's progress
          ScrollTrigger.create({
            trigger: section,
            start: "top top",
            end: "bottom bottom",
            onUpdate: (self) => {
              scrollState.hero = self.progress;
            },
            onRefresh: (self) => {
              scrollState.hero = self.progress;
            },
          });

          // the type steps aside for the push-in; one timeline per layout
          const tl = gsap.timeline({
            defaults: { ease: "none" },
            scrollTrigger: { trigger: section, start: "top top", end: "bottom bottom", scrub: scrub.scene },
          });
          if (isSplit) {
            tl.to(".hero-title", { autoAlpha: 0, xPercent: -8, duration: 0.3 }, 0.28).to(
              ".hero-line",
              { autoAlpha: 0, xPercent: -8, duration: 0.3 },
              0.24,
            );
          } else {
            tl.to(".hero-line", { autoAlpha: 0, y: 24, duration: 0.25 }, 0.12).to(
              ".hero-title",
              { autoAlpha: 0, y: -24, duration: 0.25 },
              0.3,
            );
          }
          // the 0 → 1 scale of the timeline is the pin's progress
          tl.set({}, {}, 1);

          return () => {
            scrollState.hero = 0;
          };
        },
      );
      return () => mm.revert();
    },
    { scope: sectionRef },
  );

  return (
    <section ref={sectionRef} id="hero" aria-labelledby="hero-heading" className="hero" data-stage={status}>
      <div className="hero-stage">
        {/* the 3D stage portals the hero's drei <View> in here (src/three/stage.tsx) */}
        <div id="hero-view" className="hero-view" aria-hidden="true" />

        <div className="hero-layout">
          <h1 id="hero-heading" tabIndex={-1} className="hero-title">
            <Wordmark className="hero-wordmark" />
          </h1>

          <div className="hero-model-cell">
            <div id="hero-model" className="hero-model">
              <picture>
                <source
                  media={HERO_SPLIT_MEDIA}
                  type="image/avif"
                  srcSet={posterSrcSet(split, "avif")}
                  sizes={split.sizes}
                />
                <source
                  media={HERO_SPLIT_MEDIA}
                  type="image/webp"
                  srcSet={posterSrcSet(split, "webp")}
                  sizes={split.sizes}
                />
                <source type="image/avif" srcSet={posterSrcSet(stack, "avif")} sizes={stack.sizes} />
                <source type="image/webp" srcSet={posterSrcSet(stack, "webp")} sizes={stack.sizes} />
                <img
                  className="hero-poster"
                  src={`${heroPoster.dir}/${stack.name}-${fallback.width}.webp`}
                  width={fallback.width}
                  height={fallback.height}
                  alt={heroPoster.alt}
                  // the giraffe comes first: this is below the fold
                  loading="lazy"
                  decoding="async"
                />
              </picture>
            </div>
          </div>

          <p className="hero-line">{brandLines.hero}</p>
        </div>
      </div>
    </section>
  );
}
