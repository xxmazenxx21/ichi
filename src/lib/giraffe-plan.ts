// The giraffe's choreography (src/components/sections/giraffe.tsx), in one place.
//
// The painting is a stack of flat layers at different depths. Everything on screen is a
// pure function of the scroll (`giraffeView.s`, svh since the stage stuck), the intro's
// pull-back (`giraffeView.reveal`) and the stage's size, so scrolling back undoes it.
//
// Three things draw from these numbers, so they always line up:
//   the poster    the framed painting as one image, until the layers are ready
//   the 3D        src/three/giraffe/giraffe-scene.tsx (mid and high tiers)
//   the DOM rig   src/three/giraffe/giraffe-dom.tsx (low tiers, no WebGL)
//
// Units: pixels of the painting (1066 × 1600, y down), depth towards the visitor.
//
//   s     0 …  8   the framed painting
//         8 …  90  pop out: the layers part, the camera comes closer
//        90 … 140  the giraffe looks around
//       140 … 230  down the neck, until the porcelain fills the screen
//       230 … 245  hold
//       245 … 312  back up to the mouth
//       318 … 385  the trade: the carrot slides out as the hot chocolate slides in (drinks-plan.ts)
//       378 … 400  "Traded the carrot. Obviously."
//       385 … 440  hold, then the painting scrolls away and the cup goes on alone

import { PAINTING } from "@/data/giraffe-layers";

/** svh of scroll while the stage is stuck */
export const GIRAFFE_RUN = 440;

/** the carrot's way out; the cup's way in is the same curve */
export const CARROT = { from: 318, to: 385 } as const;
/** the line beside the trade: in, and out again before the painting leaves */
export const TRADE_LINE = { from: 378, to: 398, out: GIRAFFE_RUN - 9 } as const;

/** the painting's ground where the intro meets it: the intro's maroon turns into this */
export const PAINTED_GROUND = "#561d16";

/** mutable on purpose, like scrollState: GSAP writes, the frame loops read */
export const giraffeView = {
  /** scroll position, smoothed by the scrub */
  s: 0,
  /** 0 = so close that only the painted ground is seen, 1 = the scroll's own camera */
  reveal: 1,
  onScreen: false,
};

/** depth of each layer when fully popped out */
export const DEPTH = { neck: 45, ears: 225, head: 285, carrot: 320 } as const;

/** where the cup will be held: the middle of the mouth, and the slot's width */
export const MOUTH = { x: 543, y: 975, width: 190 } as const;
/**
 * Where the mouth is now, with the head's turn: painting px (y down) and depth. Whoever draws the
 * giraffe writes it every frame; the cup of the drinks section follows it.
 */
export const mouthNow = { x: 543, y: 975, depth: 0 };
/** the muzzle, which covers what the giraffe holds (around mouthNow) */
export const MUZZLE = { dx: 3, dy: -80, rx: 98, ry: 105 } as const;
/** the head turns about this point, where it meets the neck */
export const HEAD_PIVOT = { x: 546, y: 880 } as const;
/** the middle of the face: the look is measured from here */
export const FACE = { x: 545, y: 640 } as const;

/** vertical field of view; the camera's distance follows from the zoom */
export const FOV = 30;
const LENS = 0.5 / Math.tan((FOV * Math.PI) / 360);

/** the frame's outer edge, without the shadow it casts on the wall */
const FRAME_BOX = { width: PAINTING.width + 224, height: PAINTING.height + 224 };

export type GiraffeCamera = {
  /** the point of the painting in the middle of the stage */
  x: number;
  y: number;
  /** CSS px per painting px, on the canvas */
  zoom: number;
  /** how far the eye is, in painting px */
  distance: number;
  /** the eye's sideways drift: near layers move against far ones */
  drift: number;
};

type Shot = { x: number; y: number; zoom: number };

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
export const smooth = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const mixZoom = (a: number, b: number, t: number) => a * Math.exp(Math.log(b / a) * t);

/** the neck's width at a height of the painting (measured on the layer) */
const neckWidth = (y: number) => 170 + 92 * clamp01((y - 1080) / 470) ** 1.25;

/** the camera's stops for a stage of w × h px */
function shots(w: number, h: number) {
  // the frame with a little wall around it
  const framed: Shot = { x: PAINTING.width / 2, y: PAINTING.height / 2, zoom: Math.min((w * 0.92) / FRAME_BOX.width, (h * 0.92) / FRAME_BOX.height) };
  // ears and horns in view
  const face: Shot = { x: 535, y: 600, zoom: Math.min(w / 960, h / 1150) };
  // only porcelain: as wide as the neck is at the top of the screen
  const neck: Shot = { x: 549, y: 1470, zoom: 0 };
  for (let i = 0, top = 1400; i < 8; i++) {
    neck.zoom = w / (neckWidth(top) * 0.93);
    const half = h / 2 / neck.zoom;
    neck.y = Math.min(1480, 1572 - half);
    top = neck.y - half;
  }
  // the mouth with the whole carrot (wide screens) or most of it, and never past the canvas
  const mouth: Shot = { x: 533, y: 0, zoom: Math.max(w / 1030, h / 1080) };
  mouth.y = Math.min(935, 1585 - h / 2 / mouth.zoom);
  mouth.x = mix(543, 533, clamp01(w / mouth.zoom / 1030));
  // empty canvas, beside the neck: where the intro's maroon turns into the painting
  const ground: Shot = { x: 895, y: 1310, zoom: Math.max(w / 310, h / 520) };
  return { framed, face, neck, mouth, ground };
}

/**
 * The camera. `w` and `h` are the stage's size (100lvh); `fold` is the height really seen
 * with a phone's URL bar out (100svh): the shots are composed for that.
 */
export function cameraAt(s: number, reveal: number, w: number, h: number, fold: number, out: GiraffeCamera): void {
  const { framed, face, neck, mouth, ground } = shots(w, fold);
  let { x, y, zoom } = framed;
  if (s > 8) {
    const t = smooth(8, 90, s);
    x = mix(framed.x, face.x, t);
    y = mix(framed.y, face.y, t);
    zoom = mixZoom(framed.zoom, face.zoom, t);
  }
  if (s > 140) {
    // down first, then in
    const move = smooth(140, 216, s);
    x = mix(face.x, neck.x, move);
    y = mix(face.y, neck.y, move);
    zoom = mixZoom(face.zoom, neck.zoom, smooth(152, 230, s));
  }
  if (s > 245) {
    // out first, then up
    const move = smooth(256, 312, s);
    x = mix(neck.x, mouth.x, move);
    y = mix(neck.y, mouth.y, move);
    zoom = mixZoom(neck.zoom, mouth.zoom, smooth(245, 300, s));
  }
  if (reveal < 1) {
    // a straight pull back: the middle of the screen moves with the size, so nothing swings
    const z = mixZoom(ground.zoom, zoom, reveal);
    const k = (1 / z - 1 / zoom) / (1 / ground.zoom - 1 / zoom);
    x = mix(x, ground.x, k);
    y = mix(y, ground.y, k);
    zoom = z;
  }
  out.x = x;
  out.y = y + (h - fold) / 2 / zoom;
  out.zoom = zoom;
  out.distance = (h * LENS) / zoom;
  // a slow walk past the painting while the giraffe looks around
  out.drift = 150 * (smooth(20, 80, s) * -1 + smooth(80, 165, s) * 2 - smooth(165, 225, s));
}

/** how far the layers have parted, 0 (flat) → 1 */
export function popAt(s: number): number {
  return smooth(8, 90, s) - 0.8 * smooth(150, 225, s) + 0.45 * smooth(245, 312, s);
}

/** the carrot's way out */
export function carrotAt(s: number) {
  const t = clamp01((s - CARROT.from) / (CARROT.to - CARROT.from));
  const slide = t * t * (3 - 2 * t);
  return {
    /** painting px, pulled out by its leaves */
    x: -1050 * slide,
    y: 60 * slide,
    /** radians, about the mouth */
    turn: -0.05 * slide,
    opacity: 1 - smooth(0.55, 0.95, t),
    /** the line where the lips close on it, gone as soon as it moves */
    crease: 1 - smooth(0, 0.22, t),
    /** the mouth that holds it (1) → the mouth without it (0) */
    mouth: 1 - smooth(0.4, 0.8, t),
  };
}

/** a point of the painting, at a depth, on the stage (CSS px); returns px per painting px there */
export function project(cam: GiraffeCamera, w: number, h: number, x: number, y: number, depth: number, out: { x: number; y: number }): number {
  const f = cam.distance / (cam.distance - depth);
  out.x = w / 2 + ((x - cam.x) * f + cam.drift * (1 - f)) * cam.zoom;
  out.y = h / 2 + (y - cam.y) * f * cam.zoom;
  return f * cam.zoom;
}

/** tiers with the layers in the DOM instead of the 3D (QualityLevel 0 and 1) */
export const GIRAFFE_DOM_MAX_LEVEL = 1;

export const giraffeAssets = "/assets/giraffe";
