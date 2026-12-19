import { useEffect, useRef, useState, type CSSProperties } from "react";

import { SquiggleArrow } from "@/components/brand/squiggle-arrow";
import { ProductImage } from "@/components/product-image";
import { productImages } from "@/data/image-manifest";
import { formatPrice, getItem } from "@/data/menu";
import { GIRAFFE_RUN, giraffeView } from "@/lib/giraffe-plan";
import { gsap, ScrollTrigger, useGSAP } from "@/lib/gsap";
import { scrub } from "@/lib/motion-tokens";
import { beatAt, POUR_OVERLAP, POUR_RUN, pourPlan, pourSteps, pourView, type PourBeatId } from "@/lib/pour-plan";
import { scrollState } from "@/lib/scroll-state";
import { cueSound } from "@/lib/sound";
import { requestPour, stage, useStage } from "@/lib/stage";
import { usePrefersReducedMotion } from "@/lib/use-reduced-motion";

/** the drink the pour makes (CLAUDE.md §7): name, price and photo from menu.ts */
const drink = getItem("item-05");

/**
 * 2 · the pour — a drink comes together: ice → milk → espresso.
 *
 * Real-time 3D in the page's one canvas (src/three/pour/): a dark studio, a
 * tall clear glass, ice, milk, espresso marbling down through it — every
 * object a pure function of the scroll, so scrolling back un-pours. This
 * section is the DOM side: a tall section with a sticky stage the 3D View
 * tracks (#pour-view), ONE scrubbed GSAP timeline that writes the scroll
 * position for the 3D (pourView.s) and moves the DOM words, lines and payoff.
 *
 * The section starts while the hero is still pushing in on the hero's cup:
 * it overlaps the hero's last screen, and the lens opens from the cup into the
 * glass's dark mouth. At the end the page's own background rises in 3D and the real
 * product photo lands with its name and price.
 *
 * Loading: the pour's chunk is requested in idle time once the intro is over
 * and the hero model is in, or when the visitor is halfway through the hero.
 * Choreography: src/lib/pour-plan.ts and src/three/pour/choreo.ts.
 * The big words are drawn in 3D behind the glass on mid/high tiers (the DOM
 * keeps them for screen readers); on low tiers, before the 3D is live and in
 * reduced motion the DOM shows them.
 */
export function Pour({ introDone }: { introDone: boolean }) {
  const calm = usePrefersReducedMotion();
  return calm ? <PourCalm /> : <PourScrub introDone={introDone} />;
}

type IdleWindow = Window & { requestIdleCallback?: (cb: () => void, options?: { timeout: number }) => number };

function PourScrub({ introDone }: { introDone: boolean }) {
  const sectionRef = useRef<HTMLElement>(null);
  const introGate = useRef<((done: boolean) => void) | null>(null);
  // the pour has been requested: its payoff photo may load too
  const [armed, setArmed] = useState(false);
  const snapshot = useStage();
  const live = snapshot.pour === "live";
  const words3d = live && snapshot.pourWords3d;
  // no WebGL, or the pour's 3D gave up: the stills from the real render crossfade by beat (only then downloaded)
  const stills = snapshot.status === "fallback" || snapshot.pour === "failed";

  useGSAP(
    () => {
      const section = sectionRef.current;
      if (!section) return;

      let disposed = false;
      let asked = false;
      let introOver = false;

      const ask = () => {
        if (asked || disposed) return;
        asked = true;
        setArmed(true);
        requestPour();
      };

      // Early, but never before the intro is over and the hero model is in:
      // in idle time. Nothing of the pour is requested before that, so the
      // intro, the poster (LCP) and the hero model keep the whole connection.
      const maybeAsk = () => {
        // the giraffe comes first: compiling these shaders would drop frames in its scroll
        const giraffe = document.getElementById("giraffe");
        if (giraffe && giraffeView.s < GIRAFFE_RUN * 0.93) return;
        if (asked || !introOver) return;
        const { status } = stage.getSnapshot();
        if (status !== "ready" && status !== "live") return;
        const w = window as IdleWindow;
        if (w.requestIdleCallback) w.requestIdleCallback(ask, { timeout: 3000 });
        else window.setTimeout(ask, 200);
      };
      const unsubscribe = stage.subscribe(maybeAsk);
      introGate.current = (done) => {
        introOver = done;
        maybeAsk();
      };
      ScrollTrigger.create({
        trigger: document.getElementById("giraffe") ?? section,
        start: "bottom 160%",
        onEnter: () => gsap.delayedCall(1, maybeAsk),
      });
      // the visitor is halfway through the hero: now
      const hero = document.getElementById("hero");
      ScrollTrigger.create({
        trigger: hero ?? section,
        start: hero ? "top top" : "top bottom",
        end: hero ? "bottom bottom" : "bottom top",
        onUpdate: (self) => {
          if (self.progress >= 0.5) ask();
        },
        onRefresh: (self) => {
          if (self.progress >= 0.5) ask();
        },
        onLeave: ask,
      });

      const io = new IntersectionObserver(([entry]) => {
        pourView.onScreen = entry.isIntersecting;
      });
      io.observe(section);

      /** raw scroll (not the scrub's smoothed one) */
      const onRaw = (progress: number) => {
        scrollState.pour = progress;
        pourView.stuck = progress > 0 && progress < 1;
        // for the report: when the visitor first reached the dive
        if (pourView.stuck && !section.dataset.diveAt) section.dataset.diveAt = String(Math.round(performance.now()));
      };

      // ONE scrubbed timeline, in svh of scroll (pour-plan.ts): its smoothed
      // position is what the 3D draws (pourView.s, read every frame), and it
      // moves the DOM words, lines, scrim and payoff — they never drift apart
      let beat: PourBeatId | null = null;
      let last = 0;
      const tl = gsap.timeline({
        defaults: { ease: "none" },
        scrollTrigger: {
          trigger: section,
          start: "top top",
          end: "bottom bottom",
          scrub: scrub.scene,
          onUpdate: (self) => onRaw(self.progress),
          onRefresh: (self) => onRaw(self.progress),
        },
        onUpdate: () => {
          // a cue per beat, scrolling forward (a no-op until sound exists)
          const s = pourView.s;
          const now = s < pourPlan.beats.ice.from ? null : beatAt(s);
          if (now !== beat) {
            if (now && s > last) cueSound(`pour-${now}`);
            beat = now;
          }
          last = s;
          // the fallback stills: the espresso's stays through the finish, until the curtain
          const still = now ?? (s >= pourPlan.beats.espresso.to && s < pourPlan.curtain.from ? "espresso" : "");
          if (section.dataset.still !== still) section.dataset.still = still;
        },
      });
      tl.to(pourView, { s: POUR_RUN, duration: POUR_RUN }, 0);

      const q = gsap.utils.selector(section);
      // without the 3D (not live yet, or failed): a night backdrop under the DOM words
      tl.fromTo(q(".pour-backdrop"), { opacity: 0 }, { opacity: 1, duration: 40 }, 2).to(
        q(".pour-backdrop"),
        { opacity: 0, duration: 40 },
        pourPlan.curtain.from,
      );
      // the scrim is there for the lines (AA over the brightest floor reflection)
      tl.fromTo(q(".pour-scrim"), { opacity: 0 }, { opacity: 1, duration: 30 }, pourPlan.reveal.to - 10).to(
        q(".pour-scrim"),
        { opacity: 0, duration: 30 },
        pourPlan.curtain.from - 10,
      );

      for (const step of pourSteps) {
        const [a, b, c, d] = pourPlan.words[step.id];
        const word = q(`[data-step="${step.id}"] .pour-word`);
        const line = q(`[data-step="${step.id}"] .pour-line`);
        tl.fromTo(word, { yPercent: 112 }, { yPercent: 0, duration: b - a, ease: "power3.out" }, a)
          .to(word, { yPercent: -112, duration: d - c, ease: "power2.in" }, c)
          .fromTo(line, { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: (b - a) * 0.8, ease: "power2.out" }, a + 8)
          .to(line, { opacity: 0, duration: (d - c) * 0.6 }, c);
      }

      // the payoff lands on the page's own background (the 3D's curtain rose to it)
      const { from: p0 } = pourPlan.payoff;
      tl.fromTo(
        q(".pour-payoff-media"),
        { yPercent: 26, scale: 0.94, opacity: 0 },
        { yPercent: 0, scale: 1, opacity: 1, duration: 40, ease: "power3.out" },
        p0,
      )
        .fromTo(
          q(".pour-payoff-name, .pour-payoff-price"),
          { y: 22, opacity: 0 },
          { y: 0, opacity: 1, duration: 26, stagger: 7, ease: "power3.out" },
          p0 + 18,
        )
        .fromTo(q(".pour-payoff-category"), { opacity: 0 }, { opacity: 1, duration: 20 }, p0 + 30)
        .fromTo(
          q(".pour-payoff-arrow"),
          { opacity: 0, scale: 0.7, rotate: -10 },
          { opacity: 1, scale: 1, rotate: 0, duration: 24, ease: "back.out(1.6)" },
          p0 + 36,
        );
      tl.set({}, {}, POUR_RUN);

      return () => {
        disposed = true;
        unsubscribe();
        introGate.current = null;
        io.disconnect();
        pourView.onScreen = false;
        pourView.stuck = false;
        pourView.s = 0;
        scrollState.pour = 0;
      };
    },
    { scope: sectionRef },
  );

  // the intro is over (its overlay has left): the pour may be requested once the hero model is in
  useEffect(() => introGate.current?.(introDone), [introDone]);

  return (
    <section
      ref={sectionRef}
      id="pour"
      aria-labelledby="pour-heading"
      className="pour"
      data-pour={live ? "live" : snapshot.pour}
      data-words={words3d ? "3d" : "dom"}
      style={{ "--pour-run": POUR_RUN, "--pour-overlap": POUR_OVERLAP } as CSSProperties}
    >
      <div className="pour-stage">
        <div className="pour-backdrop" aria-hidden="true">
          {stills
            ? pourSteps.map((step) => <PourStill key={step.id} beat={step.id} className="pour-backdrop-still" />)
            : null}
        </div>
        {/* the 3D View tracks this box (src/three/stage.tsx) */}
        <div id="pour-view" className="pour-view" aria-hidden="true" />
        <div className="pour-scrim" aria-hidden="true" />

        <h2 id="pour-heading" className="sr-only">
          Pour section title
        </h2>
        <ol className="pour-steps">
          {pourSteps.map((step) => (
            <li key={step.id} className="pour-step" data-step={step.id}>
              <span className="pour-word-mask">
                <span className="pour-word">{step.word}</span>
              </span>
              <span className="pour-line">{step.line}</span>
            </li>
          ))}
        </ol>

        <PourPayoff armed={armed} />
      </div>
    </section>
  );
}

const STILLS = `${import.meta.env.BASE_URL}assets/pour/stills`;

/**
 * One beat as a still, captured from the real-time render (scripts/pour-stills-capture.js):
 * reduced motion and no-WebGL. Decorative — the DOM words beside it carry the beat.
 */
function PourStill({ beat, className }: { beat: PourBeatId; className: string }) {
  return (
    <picture>
      <source media="(min-aspect-ratio: 9/10)" type="image/avif" srcSet={`${STILLS}/${beat}-desktop.avif`} />
      <source media="(min-aspect-ratio: 9/10)" type="image/webp" srcSet={`${STILLS}/${beat}-desktop.webp`} />
      <source type="image/avif" srcSet={`${STILLS}/${beat}-phone.avif`} />
      <img
        src={`${STILLS}/${beat}-phone.webp`}
        alt=""
        width={720}
        height={1280}
        loading="lazy"
        decoding="async"
        className={className}
        data-still={beat}
      />
    </picture>
  );
}

const payoffPhoto = productImages["item-05"][0];
/** "100 egp" from menu.ts, set as a menu sets a price: the amount, then a smaller unit (read as one) */
const [amount, unit] = formatPrice(drink.price).split("\u00a0");

/**
 * The real drink: its photo (≤ 240 CSS px), its menu category, name and price.
 * `armed`: the scrubbed pour overlaps the hero's last screen, so its payoff
 * sits inside the browser's lazy-load margin from the first frame — the photo
 * is only mounted once the pour starts loading (a same-ratio box holds its place).
 */
function PourPayoff({ armed = true }: { armed?: boolean }) {
  return (
    <div className="pour-payoff">
      <div className="pour-payoff-media">
        {armed ? (
          <ProductImage
            slug="item-05"
            name={drink.name}
            sizes="(min-width: 48rem) 240px, 210px"
            className="pour-payoff-image"
          />
        ) : (
          <div
            className="pour-payoff-image"
            style={{ aspectRatio: `${payoffPhoto.width} / ${payoffPhoto.height}` }}
          />
        )}
        <SquiggleArrow className="pour-payoff-arrow" />
        <p className="pour-payoff-category">
          <span>{drink.category}</span>
        </p>
      </div>
      <h3 className="pour-payoff-name">{drink.name}</h3>
      <p className="pour-payoff-price price">
        <span>{amount}</span>
        {"\u00a0"}
        <span className="pour-payoff-unit">{unit}</span>
      </p>
    </div>
  );
}

/** reduced motion: the three beats as stacked frames that crossfade in, then the payoff */
function PourCalm() {
  const listRef = useRef<HTMLOListElement>(null);

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) (entry.target as HTMLElement).dataset.seen = "";
        }
      },
      { threshold: 0.35 },
    );
    for (const step of list.children) io.observe(step);
    return () => io.disconnect();
  }, []);

  return (
    <section id="pour" aria-labelledby="pour-heading" className="pour-calm">
      <h2 id="pour-heading" className="sr-only">
        Pour section title
      </h2>
      <ol ref={listRef} className="pour-calm-steps">
        {pourSteps.map((step) => (
          <li key={step.id} className="pour-calm-step" data-step={step.id}>
            <PourStill beat={step.id} className="pour-calm-still" />
            <div className="pour-scrim" aria-hidden="true" />
            <p className="pour-calm-text">
              <span className="pour-word">{step.word}</span>
              <span className="pour-line">{step.line}</span>
            </p>
          </li>
        ))}
      </ol>
      <div className="pour-calm-payoff">
        <PourPayoff />
      </div>
    </section>
  );
}
