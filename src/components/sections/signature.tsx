import { useEffect, useRef, type CSSProperties, type MouseEvent } from "react";

import { Kanji } from "@/components/brand/kanji";
import { DrinkStill } from "@/components/drink-still";
import { featuredDrinks, type FeaturedItem } from "@/data/menu";
import { DRINKS_FROM, DRINKS_RUN, drinkBlocks, drinkSnaps, drinksView, handOff, menuLink } from "@/lib/drinks-plan";
import { GIRAFFE_RUN } from "@/lib/giraffe-plan";
import { opensElsewhere, takeStop, toMenu } from "@/lib/fast-forward";
import { gsap, ScrollTrigger, useGSAP } from "@/lib/gsap";
import { kanjiReading } from "@/lib/kanji";
import { useLenis } from "@/lib/lenis-context";
import { media, scrub } from "@/lib/motion-tokens";
import { requestDrinks, stage, useStage } from "@/lib/stage";
import { usePrefersReducedMotion } from "@/lib/use-reduced-motion";

/**
 * 2 · the signature drinks: ichi means "one", so we count. 一 二 三: each kanji is written with a brush,
 * and its strokes become the drink (the paper cup's wave, the layers in the clear ones).
 *
 * The stage sticks while the giraffe still holds its last shot: the first cup is in its mouth, and travels
 * down from there. ONE scrubbed timeline writes the position (drinksView.s) and moves the words; the 3D
 * (src/three/drinks) reads it. Choreography: src/lib/drinks-plan.ts. The drinks: `featured` in menu.ts.
 *
 * Phones rest on one drink per swipe. Reduced motion, no WebGL or a failed chunk: three still cups.
 */
export function Signature() {
  const calm = usePrefersReducedMotion();
  const { status, drinks } = useStage();
  return calm || status === "fallback" || drinks === "failed" ? <SignatureStill /> : <SignatureScrub />;
}

function Heading() {
  return (
    <h2 id="signature-heading" className="sr-only">
      The signature drinks: one, two, three
    </h2>
  );
}

function Words({ item }: { item: FeaturedItem }) {
  const { kanji, line } = item.featured;
  return (
    <>
      <Kanji n={kanji} className="drinks-kanji" />
      <div className="drinks-words">
        <p className="drinks-reading">{kanjiReading[kanji]}</p>
        <h3 className="drinks-name">{item.name}</h3>
        <p className="drinks-line">{line}</p>
      </div>
    </>
  );
}

function MenuLink() {
  const lenis = useLenis();
  const go = (event: MouseEvent) => {
    if (opensElsewhere(event)) return;
    event.preventDefault();
    toMenu(lenis);
  };
  return (
    <a href="#menu" className="drinks-menu" onClick={go}>
      Full menu
    </a>
  );
}

/** dev only: `?snap=off` lets a phone-sized page rest anywhere (QA: screenshots of exact moments) */
const NO_SNAP = import.meta.env.DEV && new URLSearchParams(window.location.search).get("snap") === "off";

const stops = drinkSnaps.map((s) => s / DRINKS_RUN);
/** less than this is not a swipe */
const STILL = 0.004;
/**
 * Where a swipe that ended at `progress` settles, given where it started (a stop, or wherever a glide was
 * stopped by hand): the next stop in its direction, however short the swipe. Only a fling that went past
 * that one goes to the nearest stop. No swipe: it stays.
 */
function nextStop(from: number, progress: number): number {
  const moved = progress - from;
  if (Math.abs(moved) < STILL) return from;
  const next = moved > 0 ? (stops.find((stop) => stop > from + STILL) ?? 1) : (stops.findLast((stop) => stop < from - STILL) ?? 0);
  if (Math.abs(moved) <= Math.abs(next - from)) return next;
  return stops.reduce((best, stop) => (Math.abs(stop - progress) < Math.abs(best - progress) ? stop : best));
}

type IdleWindow = Window & { requestIdleCallback?: (cb: () => void, options?: { timeout: number }) => number };

function SignatureScrub() {
  const sectionRef = useRef<HTMLElement>(null);
  const { drinks } = useStage();

  // the 3D is asked for once the giraffe's layers are in, long before its mouth is empty
  useEffect(() => {
    let timer = 0;
    const ask = () => {
      const { status, giraffe } = stage.getSnapshot();
      if (timer || status !== "live" || (giraffe !== "live" && giraffe !== "dom")) return;
      timer = window.setTimeout(() => {
        const w = window as IdleWindow;
        if (w.requestIdleCallback) w.requestIdleCallback(requestDrinks, { timeout: 1500 });
        else requestDrinks();
      }, 600);
    };
    const unsubscribe = stage.subscribe(ask);
    ask();
    return () => {
      unsubscribe();
      window.clearTimeout(timer);
    };
  }, []);

  useGSAP(
    () => {
      const section = sectionRef.current;
      if (!section) return;
      const mm = gsap.matchMedia();
      mm.add({ touch: media.touch, all: "(prefers-reduced-motion: no-preference)" }, (context) => {
        const { touch } = context.conditions as Record<string, boolean>;
        /** where the page last came to rest, 0 → 1 of this section */
        let rested = 0;
        const enter = (from: number) => () => {
          rested = from;
          takeStop(); // one from an earlier visit
        };
        const tl = gsap.timeline({
          defaults: { ease: "none" },
          scrollTrigger: {
            trigger: section,
            start: "top top",
            end: "bottom bottom",
            onEnter: enter(0),
            onEnterBack: enter(1),
            scrub: scrub.scene,
            // one drink per swipe (see `nextStop`)
            snap: touch && !NO_SNAP
              ? {
                  snapTo: (progress: number, self?: ScrollTrigger) => {
                    const stopped = takeStop();
                    if (self && stopped !== null && stopped >= self.start && stopped <= self.end) {
                      rested = (stopped - self.start) / (self.end - self.start);
                    }
                    rested = nextStop(rested, progress);
                    return rested;
                  },
                  inertia: false,
                  delay: 0.06,
                  duration: { min: 0.5, max: 3.6 },
                  ease: "sine.inOut",
                }
              : undefined,
          },
        });
        tl.to(drinksView, { s: DRINKS_RUN, duration: DRINKS_RUN }, 0);

        section.querySelectorAll<HTMLElement>(".drinks-item").forEach((item, i) => {
          const { text, leave } = drinkBlocks[i];
          const pieces = item.querySelectorAll(".drinks-kanji, .drinks-reading, .drinks-name, .drinks-line");
          const span = text.to - text.from;
          tl.fromTo(
            pieces,
            { opacity: 0, y: 18 },
            { opacity: 1, y: 0, duration: span * 0.7, stagger: (span * 0.3) / 3, ease: "power2.out" },
            text.from,
          );
          if (i < drinkBlocks.length - 1) tl.to(pieces, { opacity: 0, duration: 12 }, leave.from - 4);
        });
        tl.fromTo(
          section.querySelector(".drinks-menu"),
          { autoAlpha: 0, y: 14 },
          { autoAlpha: 1, y: 0, duration: menuLink.to - menuLink.from, ease: "power2.out" },
          menuLink.from,
        );
        tl.set({}, {}, DRINKS_RUN);
      });

      const io = new IntersectionObserver(([entry]) => {
        drinksView.onScreen = entry.isIntersecting;
      });
      io.observe(section);

      // on the low tiers the giraffe is images, above the page's canvas: the canvas comes in front of
      // them while the cup is in its mouth (index.css)
      let over = false;
      const lift = () => {
        const { s, onScreen } = drinksView;
        const next = onScreen && s > 0 && s < handOff.travel.to + 10 && stage.getSnapshot().giraffe === "dom";
        if (next === over) return;
        over = next;
        document.querySelector(".stage-canvas")?.toggleAttribute("data-over", over);
      };
      gsap.ticker.add(lift);

      return () => {
        gsap.ticker.remove(lift);
        document.querySelector(".stage-canvas")?.removeAttribute("data-over");
        io.disconnect();
        mm.revert();
        drinksView.onScreen = false;
        drinksView.s = 0;
      };
    },
    { scope: sectionRef },
  );

  // this section overlaps the giraffe: every place below it was measured without that if it replaced the stills
  useEffect(() => ScrollTrigger.refresh(), []);

  return (
    <section
      ref={sectionRef}
      id="signature"
      aria-labelledby="signature-heading"
      className="drinks"
      data-drinks={drinks}
      style={{ "--drinks-run": DRINKS_RUN, "--drinks-overlap": GIRAFFE_RUN - DRINKS_FROM } as CSSProperties}
    >
      <div className="drinks-stage">
        {/* what a phone shows with its URL bar out */}
        <div className="drinks-fold" aria-hidden="true" />
        {/* the 3D View tracks this box (src/three/stage.tsx) */}
        <div id="drinks-view" className="drinks-view" aria-hidden="true" />
        <Heading />
        <div className="drinks-layout">
          {/* the cup stands in this box: the 3D measures it */}
          <div className="drinks-cup" aria-hidden="true" />
          <ol className="drinks-list">
            {featuredDrinks.map((item) => (
              <li key={item.slug} className="drinks-item">
                <Words item={item} />
              </li>
            ))}
          </ol>
          <MenuLink />
        </div>
      </div>
    </section>
  );
}

/** three cups standing still, each with its kanji */
function SignatureStill() {
  return (
    <section id="signature" aria-labelledby="signature-heading" className="drinks-still">
      <Heading />
      <ol className="drinks-still-list">
        {featuredDrinks.map((item) => (
          <li key={item.slug} className="drinks-still-item">
            <DrinkStill model={item.featured.model} alt={`${item.name} in an ichi cup`} />
            <Words item={item} />
          </li>
        ))}
      </ol>
      <MenuLink />
    </section>
  );
}
