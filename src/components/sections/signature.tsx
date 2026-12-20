import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent } from "react";

import { Kanji } from "@/components/brand/kanji";
import { DrinkStill } from "@/components/drink-still";
import { featuredDrinks } from "@/data/menu";
import {
  AIM,
  beats,
  cupAt,
  DRINKS_FROM,
  DRINKS_RUN,
  drinkStops,
  drinksView,
  ease,
  handOff,
  homeOf,
  placeOf,
  projectDrink,
  projectFoot,
  shotAt,
  WIDE,
  type CupPlace,
  type DrinksShot,
} from "@/lib/drinks-plan";
import { attachRing, type Ring } from "@/lib/drinks-ring";
import { GIRAFFE_RUN } from "@/lib/giraffe-plan";
import { opensElsewhere, takeStop, toMenu } from "@/lib/fast-forward";
import { gsap, ScrollTrigger, useGSAP } from "@/lib/gsap";
import { useLenis } from "@/lib/lenis-context";
import { media, scrub } from "@/lib/motion-tokens";
import { requestDrinks, stage, useStage } from "@/lib/stage";
import { usePrefersReducedMotion } from "@/lib/use-reduced-motion";

/**
 * 2 · the signature drinks: ichi means "one", so we count. 一 二 三 are written with a brush above three cups,
 * and their strokes become the drinks (the paper cup's wave, the layers in the clear ones), all at once.
 * The three rise together, tilt towards the visitor, and stand in a ring that turns by hand.
 *
 * The stage sticks while the giraffe still holds its last shot: the first cup is in its mouth, and travels
 * down from there. ONE scrubbed timeline writes the position (drinksView.s) and moves the title; the 3D
 * (src/three/drinks) and the names over the cups read it. Choreography: src/lib/drinks-plan.ts, the ring:
 * src/lib/drinks-ring.ts. The drinks: `featured` in menu.ts.
 *
 * Reduced motion, no WebGL or a failed chunk: three still cups, and a tap still brings one to the middle.
 */
export function Signature() {
  const calm = usePrefersReducedMotion();
  const { status, drinks } = useStage();
  return calm || status === "fallback" || drinks === "failed" ? <SignatureStill /> : <SignatureScrub />;
}

function Title() {
  return (
    <div className="drinks-title">
      <p className="drinks-label">Signatures</p>
      <h2 id="signature-heading" className="drinks-heading">
        The usual suspects.
      </h2>
    </div>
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

function Arrows({ onStep }: { onStep: (by: number) => void }) {
  return ([-1, 1] as const).map((way) => (
    <button
      key={way}
      type="button"
      className="drinks-arrow"
      data-way={way}
      aria-label={way < 0 ? "Previous drink" : "Next drink"}
      onClick={() => onStep(way)}
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
        <path d={way < 0 ? "M15 5l-7 7 7 7" : "M9 5l7 7-7 7"} />
      </svg>
    </button>
  ));
}

/** left and right turn the ring while the focus is on a cup or an arrow */
function onArrowKeys(event: KeyboardEvent, step: (by: number) => void) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const by = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
  if (!by) return;
  event.preventDefault();
  step(by);
}

/** dev only: `?snap=off` lets a phone-sized page rest anywhere (QA: screenshots of exact moments) */
const NO_SNAP = import.meta.env.DEV && new URLSearchParams(window.location.search).get("snap") === "off";

/** svh: this close to a stop, it is there */
const NEAR = 2;
/**
 * Where a phone settles after a swipe: on to the next stop in its direction, so the drinks never rest
 * half-made. Once they stand there (the last stop) nothing pulls: the page scrolls freely.
 */
function settleAt(progress: number, direction: number): number {
  const s = progress * DRINKS_RUN;
  const last = drinkStops[drinkStops.length - 1];
  if (s >= last || drinkStops.some((stop) => Math.abs(stop - s) < NEAR)) return progress;
  const next = direction > 0 ? drinkStops.find((stop) => stop > s) : drinkStops.findLast((stop) => stop < s);
  return (next ?? s) / DRINKS_RUN;
}

type IdleWindow = Window & { requestIdleCallback?: (cb: () => void, options?: { timeout: number }) => number };

function SignatureScrub() {
  const sectionRef = useRef<HTMLElement>(null);
  const ringRef = useRef<Ring>(null);
  const [front, setFront] = useState(0);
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
      const find = (selector: string) => section?.querySelector<HTMLElement>(selector);
      const view = find(".drinks-view");
      const fold = find(".drinks-fold");
      const form = find(".drinks-form");
      const stand = find(".drinks-stand");
      const surface = find(".drinks-ring");
      if (!section || !view || !fold || !form || !stand || !surface) return;

      const mm = gsap.matchMedia();
      mm.add({ touch: media.touch, all: "(prefers-reduced-motion: no-preference)" }, (context) => {
        const { touch } = context.conditions as Record<string, boolean>;
        const tl = gsap.timeline({
          defaults: { ease: "none" },
          scrollTrigger: {
            trigger: section,
            start: "top top",
            end: "bottom bottom",
            onEnter: takeStop, // one from an earlier visit
            onEnterBack: takeStop,
            scrub: scrub.scene,
            snap:
              touch && !NO_SNAP
                ? {
                    // a glide that was stopped by hand stays where it was stopped
                    snapTo: (progress: number, self?: ScrollTrigger) =>
                      takeStop() === null ? settleAt(progress, self?.direction ?? 1) : progress,
                    inertia: false,
                    delay: 0.06,
                    duration: { min: 0.5, max: 4.2 },
                    ease: "sine.inOut",
                  }
                : undefined,
          },
        });
        tl.to(drinksView, { s: DRINKS_RUN, duration: DRINKS_RUN }, 0);
        const { title, menu } = beats;
        tl.fromTo(
          section.querySelectorAll(".drinks-label, .drinks-heading"),
          { opacity: 0, y: 18 },
          { opacity: 1, y: 0, duration: (title.to - title.from) * 0.75, stagger: (title.to - title.from) * 0.25, ease: "power2.out" },
          title.from,
        );
        tl.fromTo(
          section.querySelector(".drinks-menu"),
          { autoAlpha: 0, y: 14 },
          { autoAlpha: 1, y: 0, duration: menu.to - menu.from, ease: "power2.out" },
          menu.from,
        );
      });

      // the stage as it is laid out, for the 3D and for the names
      const ro = new ResizeObserver(() => {
        const box = ({ offsetLeft: x, offsetTop: y, offsetWidth: width, offsetHeight: height }: HTMLElement) => ({ x, y, width, height });
        const wide = window.matchMedia(WIDE).matches;
        const turned = drinksView.size !== null && drinksView.size.wide !== wide;
        drinksView.size = { w: view.clientWidth, h: view.clientHeight, fold: fold.clientHeight, wide, form: box(form), stand: box(stand) };
        // a phone's arrows stand on the line of the name
        projectFoot(shotAt(DRINKS_RUN, drinksView.size, shot), { x: 0, y: 0, z: 0, front: 1, facing: 0 }, at);
        surface.style.setProperty("--foot", `${at.y.toFixed(1)}px`);
        // another drink is in the middle now
        if (turned) ring.reset();
        placed = "";
      });

      // ---- the names and the buttons over the cups ----
      const cups = Array.from(section.querySelectorAll<HTMLElement>(".drinks-cup"), (cup) => ({
        button: cup.querySelector<HTMLElement>("button"),
        name: cup.querySelector<HTMLElement>(".drinks-name"),
      }));
      const shot: DrinksShot = { x: 0, y: 0, scale: 1, elevation: 0 };
      const place: CupPlace = { x: 0, y: 0, z: 0, front: 0, facing: 0 };
      const at = { x: 0, y: 0 };
      /** px from the front cup to the next one */
      let reach = 200;
      let placed = "";
      let live = false;
      let over = false;

      const ring = attachRing({ surface, reach: () => reach, onFront: setFront });
      ringRef.current = ring;

      const follow = () => {
        const { s, turn, size, onScreen } = drinksView;
        // on the low tiers the giraffe is images, above the page's canvas: the canvas comes in front of
        // them while the cup is in its mouth (index.css)
        const lifted = onScreen && s > 0 && s < handOff.travel.to + 10 && stage.getSnapshot().giraffe === "dom";
        if (lifted !== over) {
          over = lifted;
          document.querySelector(".stage-canvas")?.toggleAttribute("data-over", over);
        }
        // the ring takes the finger only once it is there
        const ready = onScreen && s >= beats.title.from;
        if (ready !== live) {
          live = ready;
          surface.toggleAttribute("data-live", live);
        }
        if (s < beats.settle.from && turn !== 0) ring.reset();
        if (!size || !onScreen || s < beats.names.from) {
          if (placed !== "off") for (const { name } of cups) if (name) name.style.opacity = "0";
          placed = "off";
          return;
        }
        const key = `${s.toFixed(2)} ${drinksView.turn.toFixed(4)}`;
        if (key === placed) return;
        placed = key;

        shotAt(s, size, shot);
        const shown = ease(beats.names, s);
        cups.forEach(({ button, name }, i) => {
          cupAt(i, s, drinksView.turn, shot, size, place);
          const scale = projectDrink(shot, place.x, place.y + AIM, place.z, at);
          if (button) {
            button.style.transform = `translate3d(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${(scale / 10).toFixed(4)})`;
            button.style.zIndex = place.front > 0.5 ? "1" : "0";
          }
          if (!name) return;
          // under the foot of its cup. On a phone only the one in front is named
          projectFoot(shot, place, at);
          // in a row all three are, except the one that is passing behind the others
          const away = Math.abs(placeOf(i, drinksView.turn, size.wide));
          const named = size.wide ? 1 - (away - 1) * 2.6 : 1 - away * 2;
          name.style.opacity = (shown * Math.min(1, Math.max(0, named))).toFixed(3);
          name.style.transform = `translate3d(${at.x.toFixed(1)}px, ${(at.y + 14 * (1 - shown)).toFixed(1)}px, 0) translateX(-50%)`;
        });
        const side = cupAt((homeOf(size.wide) + 1) % 3, s, 0, shot, size, place);
        projectDrink(shot, side.x, side.y, side.z, at);
        reach = Math.max(80, (at.x - shot.x) * (size.wide ? 1 : 0.8));
      };
      for (const box of [view, form, stand]) ro.observe(box);
      const io = new IntersectionObserver(([entry]) => {
        drinksView.onScreen = entry.isIntersecting;
      });
      io.observe(section);
      // after ScrollTrigger and the ring have written this tick's numbers
      gsap.ticker.add(follow);

      return () => {
        gsap.ticker.remove(follow);
        document.querySelector(".stage-canvas")?.removeAttribute("data-over");
        ring.destroy();
        ringRef.current = null;
        io.disconnect();
        ro.disconnect();
        mm.revert();
        drinksView.onScreen = false;
        drinksView.s = 0;
        drinksView.size = null;
      };
    },
    { scope: sectionRef },
  );

  // this section overlaps the giraffe: every place below it was measured without that if it replaced the stills
  useEffect(() => ScrollTrigger.refresh(), []);

  const step = (by: number) => ringRef.current?.step(by);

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
        {/* where the cups form, and where they stand: the plan measures both */}
        <div className="drinks-form" aria-hidden="true" />
        <div className="drinks-stand" aria-hidden="true" />
        <Title />
        <div className="drinks-ring" role="group" aria-label="The three signature drinks" onKeyDown={(event) => onArrowKeys(event, step)}>
          <ol className="drinks-cups">
            {featuredDrinks.map((item, i) => (
              <li key={item.slug} className="drinks-cup">
                <button type="button" aria-label={item.name} aria-current={i === front} onClick={() => ringRef.current?.show(i)} />
                <h3 className="drinks-name">{item.name}</h3>
              </li>
            ))}
          </ol>
          <Arrows onStep={step} />
        </div>
        <MenuLink />
      </div>
    </section>
  );
}

/** three cups standing still, each under its kanji; whichever is tapped takes the middle, at once */
function SignatureStill() {
  const [wide] = useState(() => window.matchMedia(WIDE).matches);
  const [turn, setTurn] = useState(0);
  const step = (by: number) => setTurn((now) => now + by);
  return (
    <section id="signature" aria-labelledby="signature-heading" className="drinks-still">
      <Title />
      <div className="drinks-still-ring" role="group" aria-label="The three signature drinks" onKeyDown={(event) => onArrowKeys(event, step)}>
        <ol className="drinks-still-list">
          {featuredDrinks.map((item, i) => {
            const place = Math.round(placeOf(i, turn, wide));
            return (
              <li key={item.slug} className="drinks-still-item" data-front={place === 0 ? "" : undefined} style={{ order: place }}>
                <button type="button" aria-label={item.name} aria-current={place === 0} onClick={() => step(place)}>
                  <Kanji n={item.featured.kanji} className="drinks-kanji" />
                  <DrinkStill model={item.featured.model} alt="" />
                </button>
                <h3 className="drinks-name">{item.name}</h3>
              </li>
            );
          })}
        </ol>
        <Arrows onStep={step} />
      </div>
      <MenuLink />
    </section>
  );
}
