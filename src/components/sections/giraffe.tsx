import { lazy, Suspense, useRef, useState, type CSSProperties } from "react";

import { framedWidths, giraffeRects } from "@/data/giraffe-layers";
import { framedSizes, framedSrcSet, giraffeAlt } from "@/data/giraffe-poster";
import { bootProgress } from "@/lib/boot-progress";
import { FIRST_FRAME_TASK } from "@/lib/boot-tasks";
import { cameraAt, DEPTH, FACE, GIRAFFE_RUN, giraffeAssets, giraffeView, MOUTH, popAt, project, type GiraffeCamera } from "@/lib/giraffe-plan";
import { gsap, useGSAP } from "@/lib/gsap";
import { lookFrom } from "@/lib/look-from";
import { scrub } from "@/lib/motion-tokens";
import { useStage } from "@/lib/stage";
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
 * layers part, the giraffe looks at the visitor, the camera goes down its neck until the
 * porcelain fills the screen, comes back up to the mouth, and the carrot slides out.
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

function Heading() {
  return (
    <h2 id="giraffe-heading" tabIndex={-1} className="sr-only">
      The giraffe
    </h2>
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
  const { giraffe, status } = useStage();
  const noStage = status === "fallback";
  const images = noStage || giraffe === "images" || giraffe === "dom";

  useGSAP(
    () => {
      const el = sectionRef.current;
      const box = el?.querySelector<HTMLElement>(".giraffe-stage");
      const fold = el?.querySelector<HTMLElement>(".giraffe-fold");
      const poster = el?.querySelector<HTMLElement>(".giraffe-poster");
      const slot = el?.querySelector<HTMLElement>(".giraffe-cup-slot");
      if (!el || !box || !fold || !poster || !slot) return;
      setSection(el);

      gsap.timeline({
        scrollTrigger: { trigger: el, start: "top top", end: "bottom bottom", scrub: scrub.scene },
      }).to(giraffeView, { s: GIRAFFE_RUN, duration: 1, ease: "none" });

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
        const layered = el.dataset.giraffe === "live" || el.dataset.giraffe === "dom";
        const key = `${layered} ${s.toFixed(3)} ${reveal.toFixed(5)} ${w} ${h}`;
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
        const size = project(camera, w, h, MOUTH.x, MOUTH.y, DEPTH.head * popAt(s), at) * MOUTH.width;
        slot.style.transform = `translate3d(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${(size / 100).toFixed(4)})`;
      };

      const draw = () => {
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

  return (
    <section
      ref={sectionRef}
      id="giraffe"
      aria-labelledby="giraffe-heading"
      className="giraffe"
      // poster → live (3D) or dom (images)
      data-giraffe={noStage && giraffe === "live" ? "images" : giraffe}
      style={{ "--giraffe-run": GIRAFFE_RUN } as CSSProperties}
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
            <GiraffeDom section={section} ownLook={noStage} />
          </Suspense>
        ) : null}
        {/* TODO(ichi): cup — the empty place in the giraffe's mouth, kept on it every frame in
            every renderer (100 px wide = the mouth). The ichi cup of the drinks section goes here. */}
        <div className="giraffe-cup-slot" data-slot="cup" aria-hidden="true" />
      </div>
    </section>
  );
}
