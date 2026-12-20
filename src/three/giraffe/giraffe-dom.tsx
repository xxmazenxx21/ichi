import { useEffect, useRef } from "react";

import { giraffeRects, type GiraffeLayer } from "@/data/giraffe-layers";
import { cameraAt, carrotAt, DEPTH, giraffeAssets, giraffeView, HEAD_PIVOT, MOUTH, mouthNow, popAt, project, type GiraffeCamera } from "@/lib/giraffe-plan";
import { gsap } from "@/lib/gsap";
import { stage } from "@/lib/stage";

import { attachLookInput } from "../hero/look-input";
import { createPose, EAR_JOINT } from "./pose";

// The giraffe without WebGL, for the low tiers: the same layers as images, each moved by one
// transform a frame. Same camera and same pose as the 3D; only the depth map is missing, so
// each layer turns as a flat card.

type Item = {
  name: GiraffeLayer;
  depth: number;
  /** part of the head: it follows the look */
  head?: boolean;
  /** CSS px per painting px the image is laid out at (the size it is kept sharp for) */
  base: number;
};

/** back to front */
const ITEMS: readonly Item[] = [
  { name: "canvas", depth: 0, base: 0.5 },
  { name: "shadow", depth: 0, base: 0.5 },
  { name: "carrot-shadow", depth: 0, base: 0.5 },
  { name: "neck", depth: DEPTH.neck, base: 2 },
  { name: "frame", depth: 0, base: 0.5 },
  { name: "ear-left", depth: DEPTH.ears, base: 0.8, head: true },
  { name: "ear-right", depth: DEPTH.ears, base: 0.8, head: true },
  { name: "head", depth: DEPTH.head, base: 0.8, head: true },
  { name: "carrot", depth: DEPTH.carrot, base: 0.8, head: true },
  { name: "crease", depth: DEPTH.head, base: 0.8, head: true },
  { name: "mouth", depth: DEPTH.head, base: 0.8, head: true },
];

const size = (name: GiraffeLayer) => {
  const [x0, y0, x1, y1] = giraffeRects[name];
  return { w: x1 - x0, h: y1 - y0 };
};
/** real pixels of the -1x and -2x files */
const widths = (name: GiraffeLayer) => {
  const { w } = size(name);
  return name === "neck" ? [w * 2, w * 4] : [w / 2, w];
};
const srcSet = (name: GiraffeLayer, ext: string) => {
  const [one, two] = widths(name);
  return `${giraffeAssets}/${name}-1x.${ext} ${one}w, ${giraffeAssets}/${name}-2x.${ext} ${two}w`;
};

export default function GiraffeDom({ section, ownLook }: { section: HTMLElement; /** no 3D stage to read the pointer for us */ ownLook: boolean }) {
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => (ownLook ? attachLookInput({ surfaces: [section], calm: false }) : undefined), [ownLook, section]);

  useEffect(() => {
    const root = rootRef.current;
    const box = root?.parentElement;
    const fold = section.querySelector<HTMLElement>(".giraffe-fold");
    if (!root || !box || !fold) return;
    const pictures = [...root.querySelectorAll<HTMLElement>("picture")];
    const images = [...root.querySelectorAll("img")];

    let w = 0;
    let h = 0;
    let seen = 0;
    const ro = new ResizeObserver(() => {
      w = box.clientWidth;
      h = box.clientHeight;
      seen = fold.clientHeight;
    });
    ro.observe(box);

    const camera: GiraffeCamera = { x: 0, y: 0, zoom: 1, distance: 1, drift: 0 };
    const at = { x: 0, y: 0 };
    const { step } = createPose();
    let last = 0;

    const draw = (time: number) => {
      const dt = last ? time - last : 1 / 60;
      last = time;
      if (!giraffeView.onScreen || !w) return;
      const s = giraffeView.s;
      const pop = popAt(s);
      const pose = step(dt);
      const carrot = carrotAt(s);
      cameraAt(s, giraffeView.reveal, w, h, seen, camera);

      // the mouth turns with the head, like every item of it below
      const reach = 60 + DEPTH.head * 0.9;
      mouthNow.x = MOUTH.x + Math.sin(pose.yaw) * reach;
      mouthNow.y = MOUTH.y - Math.sin(pose.pitch) * reach;
      mouthNow.depth = DEPTH.head * pop;

      ITEMS.forEach((item, i) => {
        const style = pictures[i].style;
        const [x0, y0] = giraffeRects[item.name];
        const depth = item.depth * pop;
        let x: number = x0;
        let y: number = y0;
        let opacity = 1;
        let turn = 0;
        let px = 0;
        let py = 0;
        if (item.name === "carrot" || item.name === "carrot-shadow") {
          x += carrot.x;
          y += carrot.y;
          opacity = item.name === "carrot" ? carrot.opacity : carrot.crease;
          turn = carrot.turn;
          px = HEAD_PIVOT.x - x0;
          py = 980 - y0;
        } else if (item.name === "crease") opacity = carrot.crease;
        else if (item.name === "mouth") opacity = carrot.mouth;
        else if (item.name === "ear-left" || item.name === "ear-right") {
          const joint = item.name === "ear-left" ? EAR_JOINT.left : EAR_JOINT.right;
          turn = item.name === "ear-left" ? -pose.earLeft : pose.earRight;
          px = joint.x - x0;
          py = joint.y - y0;
        }
        if (item.head) {
          // the turn of a head this deep, seen from the front: near parts travel further
          const arm = 60 + item.depth * 0.9;
          x += Math.sin(pose.yaw) * arm;
          y -= Math.sin(pose.pitch) * arm;
        }
        const scale = project(camera, w, h, x, y, depth, at) / item.base;
        const b = item.base;
        style.opacity = String(opacity);
        style.visibility = opacity > 0.003 ? "visible" : "hidden";
        style.transform =
          `translate3d(${at.x.toFixed(2)}px, ${at.y.toFixed(2)}px, 0) scale(${scale.toFixed(5)})` +
          (turn ? ` translate(${px * b}px, ${py * b}px) rotate(${turn.toFixed(5)}rad) translate(${-px * b}px, ${-py * b}px)` : "");
      });
    };

    let cancelled = false;
    // every layer decoded before any is shown: the poster covers until then
    Promise.all(images.map((img) => img.decode())).then(
      () => {
        if (cancelled) return;
        gsap.ticker.add(draw);
        requestAnimationFrame(() => {
          if (!cancelled) stage.setGiraffe("dom");
        });
      },
      (error: unknown) => console.warn("[giraffe] a layer did not load; the painting stays whole:", error),
    );
    return () => {
      cancelled = true;
      gsap.ticker.remove(draw);
      ro.disconnect();
    };
  }, [section]);

  return (
    <div ref={rootRef} className="giraffe-layers" aria-hidden="true">
      {ITEMS.map(({ name, base }) => {
        const { w, h } = size(name);
        const box = { width: w * base, height: h * base };
        return (
          <picture key={name} style={box} data-layer={name}>
            <source type="image/avif" srcSet={srcSet(name, "avif")} sizes={`${Math.round(box.width)}px`} />
            <img src={`${giraffeAssets}/${name}-1x.webp`} srcSet={srcSet(name, "webp")} sizes={`${Math.round(box.width)}px`} width={w} height={h} alt="" decoding="async" />
          </picture>
        );
      })}
    </div>
  );
}
