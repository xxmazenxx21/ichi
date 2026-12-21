import { lazy, Suspense, useEffect, useRef, useState, type CSSProperties } from "react";

import { framedWidths, giraffeRects } from "@/data/giraffe-layers";
import { DrinkStill } from "@/components/drink-still";
import { framedSizes, framedSrcSet, giraffeAlt } from "@/data/giraffe-poster";
import { featuredDrinks } from "@/data/menu";
import { bootProgress } from "@/lib/boot-progress";
import { FIRST_FRAME_TASK } from "@/lib/boot-tasks";
import { DRINKS_FROM, DRINKS_RUN } from "@/lib/drinks-plan";
import { cameraAt, cupAway, DEPTH, FACE, GIRAFFE_RUN, giraffeAssets, giraffeView, CARROT, MOUTH, mouthNow, popAt, project, TRADE_LINE, type GiraffeCamera } from "@/lib/giraffe-plan";
import { gsap, useGSAP } from "@/lib/gsap";
import { lookFrom } from "@/lib/look-from";
import { scrub } from "@/lib/motion-tokens";
import { useStage } from "@/lib/stage";
import { setCupReady, stepTrade, trade } from "@/lib/trade";
import { usePrefersReducedMotion } from "@/lib/use-reduced-motion";

/** the layers as images, for the low tiers: its own chunk, only downloaded there */
const GiraffeDom = lazy(() => import("@/three/giraffe/giraffe-dom"));

const [fx0, fy0, fx1, fy1] = giraffeRects.frame;
const FRAMED = { width: fx1 - fx0, height: fy1 - fy0 };

/**
 * 0b · the giraffe: the café's painting, in 2.5D.
 *
 * The intro hands over here: its maroon is the painting's ground, the camera pulls back
 * and the frame appears (intro.tsx tweens giraffeView.reveal). Then, with the scroll: the
 * layers part, the giraffe looks at the visitor, the camera goes straight to the carrot, and
 * the carrot is traded for a cup: the drinks section's own 3D (signature.tsx), which overlaps
 * this section's end.
 *
 * A tall section with a sticky stage and ONE scrubbed timeline that writes the position
 * (giraffeView.s); the choreography is src/lib/giraffe-plan.ts. The framed painting (one
 * image) is the first frame and follows the same camera until the layers take over: the 3D
 * on mid and high tiers, images on low ones. Reduced motion: the painting, still.
 *
 * TODO(ichi): ask the artist's permission, and credit them beside the painting.
 */
export function Giraffe() {
  return usePrefersReducedMotion() ? <GiraffeStill /> : <GiraffeScrub />;
}

let reported = false;
/** the intro waits (briefly) until the first frame behind it is decoded */
function reportFirstFrame(img: HTMLImageElement | null) {
  if (!img || reported) return;
  reported = true;
  const done = () => bootProgress.done(FIRST_FRAME_TASK);
  img.decode().then(done, done);
}

function Framed() {
  const { width, height } = FRAMED;
  return (
    <picture>
      <source type="image/avif" srcSet={framedSrcSet("avif")} sizes={framedSizes} />
      <img
        ref={reportFirstFrame}
        src={`${giraffeAssets}/framed-${framedWidths[1]}.webp`}
        srcSet={framedSrcSet("webp")}
        sizes={framedSizes}
        width={width}
        height={height}
        alt={giraffeAlt}
        loading="eager"
        // under the intro: early, but never ahead of the main JS (like its preload)
        fetchPriority="low"
        decoding="async"
      />
    </picture>
  );
}

/** the page's h1: its first scene, and where the focus goes when the intro closes */
function Heading() {
  return (
    <h1 id="giraffe-heading" tabIndex={-1} className="sr-only">
      ichi, a café in Mansoura
    </h1>
  );
}

function GiraffeStill() {
  return (
    <section id="giraffe" aria-labelledby="giraffe-heading" className="giraffe giraffe-still">
      <Heading />
      <Framed />
    </section>
  );
}

function GiraffeScrub() {
  const sectionRef = useRef<HTMLElement>(null);
  const [section, setSection] = useState<HTMLElement | null>(null);
  const { giraffe, status, drinks } = useStage();
  const noStage = status === "fallback";
  // the 3D cup cannot come: its picture takes its place in the mouth
  const picture = noStage || drinks === "failed";
  const images = noStage || giraffe === "images" || giraffe === "dom";

  useGSAP(
    () => {
      const el = sectionRef.current;
      const box = el?.querySelector<HTMLElement>(".giraffe-stage");
      const fold = el?.querySelector<HTMLElement>(".giraffe-fold");
      const poster = el?.querySelector<HTMLElement>(".giraffe-poster");
      const slot = el?.querySelector<HTMLElement>(".giraffe-cup-slot");
      const line = el?.querySelector<HTMLElement>(".giraffe-line");
      if (!el || !box || !fold || !poster || !slot || !line) return;
      setSection(el);

      gsap.timeline({
        scrollTrigger: { trigger: el, start: "top top", end: "bottom bottom", scrub: scrub.scene },
      })
        .to(giraffeView, { s: GIRAFFE_RUN, duration: GIRAFFE_RUN, ease: "none" }, 0);

      let w = 0;
      let h = 0;
      let seen = 0;
      let posterZoom = 1;
      const camera: GiraffeCamera = { x: 0, y: 0, zoom: 1, distance: 1, drift: 0 };
      const at = { x: 0, y: 0 };
      let drawn = "";

      const place = () => {
        if (!w) return;
        const { s, reveal } = giraffeView;
        const layered = isLayered();
        const cup = slot.querySelector<HTMLElement>(".drinks-still-cup");
        const key = `${layered} ${cup !== null} ${s.toFixed(3)} ${trade.s.toFixed(3)} ${reveal.toFixed(5)} ${w} ${h}`;
        const top = el.getBoundingClientRect();
        cameraAt(s, reveal, w, h, seen, camera);
        // the look is measured from the giraffe's face
        project(camera, w, h, FACE.x, FACE.y, DEPTH.head * popAt(s), at);
        lookFrom.x = at.x;
        lookFrom.y = at.y + Math.max(0, top.top) + Math.min(0, top.bottom - h);
        lookFrom.valid = true;
        if (key === drawn) return;
        drawn = key;
        if (!layered || s < 12) {
          const scale = project(camera, w, h, fx0, fy0, 0, at) / posterZoom;
          poster.style.transform = `translate3d(${at.x.toFixed(2)}px, ${at.y.toFixed(2)}px, 0) scale(${scale.toFixed(5)})`;
        }
        // the line is about the trade: it comes when that has happened, not before
        const said = 1 - (1 - Math.min(1, Math.max(0, (trade.s - TRADE_LINE.from) / (TRADE_LINE.to - TRADE_LINE.from)))) ** 2;
        line.style.opacity = (said * (1 - Math.max(0, trade.s - TRADE_LINE.out) / (GIRAFFE_RUN - TRADE_LINE.out))).toFixed(3);
        line.style.transform = `translate3d(0, ${(14 * (1 - said)).toFixed(2)}px, 0)`;
        if (!cup) return;
        // the still cup, where the 3D one cannot be drawn: in from the other side as the carrot leaves
        const size = project(camera, w, h, mouthNow.x, mouthNow.y, DEPTH.head * popAt(s), at) * MOUTH.width;
        cup.style.transform = `translate(${1050 * cupAway(trade.s) * (100 / MOUTH.width)}px, 0)`;
        slot.style.transform = `translate3d(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${(size / 100).toFixed(4)})`;
      };

      const isLayered = () => el.dataset.giraffe === "live" || el.dataset.giraffe === "dom";
      const draw = (_time: number, delta: number) => {
        stepTrade(isLayered(), Math.min(delta, 50) / 1000);
        // for QA: what the giraffe has, as far as the scroll and the cup allow
        const holds = trade.s > CARROT.from ? "cup" : "carrot";
        if (el.dataset.trade !== holds) el.dataset.trade = holds;
        if (giraffeView.onScreen) place();
        else lookFrom.valid = false;
      };

      const ro = new ResizeObserver(() => {
        w = box.clientWidth;
        h = box.clientHeight;
        seen = fold.clientHeight;
        cameraAt(0, 1, w, h, seen, camera);
        // laid out larger than it hangs, so it stays sharp while the camera pulls back from it
        posterZoom = camera.zoom * 1.6;
        poster.style.width = `${FRAMED.width * posterZoom}px`;
        // before its first paint, on screen or not yet known: unplaced, it would fill a phone's
        // screen, and an image that does is not counted for the LCP
        drawn = "";
        place();
      });
      ro.observe(box);
      const io = new IntersectionObserver(([entry]) => {
        giraffeView.onScreen = entry.isIntersecting;
      });
      io.observe(el);
      // after ScrollTrigger and the intro's tween have written this tick's numbers
      gsap.ticker.add(draw, false, false);

      return () => {
        gsap.ticker.remove(draw);
        ro.disconnect();
        io.disconnect();
        lookFrom.valid = false;
        giraffeView.onScreen = false;
        giraffeView.s = 0;
      };
    },
    { scope: sectionRef },
  );

  useEffect(() => {
    if (!picture) return;
    let gone = false;
    const img = sectionRef.current?.querySelector<HTMLImageElement>(".giraffe-cup-slot img");
    if (!img) return;
    // it waits off the screen, where a lazy image would never load
    img.loading = "eager";
    // if even this fails, the carrot stays
    img.decode().then(() => gone || setCupReady("picture", true), () => undefined);
    return () => {
      gone = true;
      setCupReady("picture", false);
    };
  }, [picture]);

  return (
    <section
      ref={sectionRef}
      id="giraffe"
      aria-labelledby="giraffe-heading"
      className="giraffe"
      // poster → live (3D) or dom (images)
      data-giraffe={noStage && giraffe === "live" ? "images" : giraffe}
      style={
        {
          "--giraffe-run": GIRAFFE_RUN,
          // the drinks' maroon is painted from here, behind the canvas (index.css)
          "--drinks-run": DRINKS_RUN,
          "--drinks-overlap": GIRAFFE_RUN - DRINKS_FROM,
        } as CSSProperties
      }
    >
      <Heading />
      <div className="giraffe-stage">
        {/* what a phone shows with its URL bar out: the shots are composed for this height */}
        <div className="giraffe-fold" aria-hidden="true" />
        {/* the 3D View tracks this box (src/three/stage.tsx) */}
        <div id="giraffe-view" className="giraffe-view" aria-hidden="true" />
        <div className="giraffe-poster">
          <Framed />
        </div>
        {images && section ? (
          <Suspense fallback={null}>
            <GiraffeDom section={section} />
          </Suspense>
        ) : null}
        {/* the giraffe's mouth, followed every frame (100 px wide = the mouth). The cup in it is the
            drinks section's 3D one (src/three/drinks); without it, its still */}
        <div className="giraffe-cup-slot" data-slot="cup" aria-hidden="true">
          {picture ? <DrinkStill model={featuredDrinks[0].featured.model} alt="" /> : null}
        </div>
        <p className="giraffe-line">Traded the carrot. Obviously.</p>
      </div>
    </section>
  );
}
