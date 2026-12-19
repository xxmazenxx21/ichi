import * as THREE from "three";

// The pour's per-frame state, as uniform objects every pour material holds by
// reference. One pour scene exists at a time, so they live here, at module
// scope: the scene (pour-scene.tsx) writes them once per frame, before
// anything draws; every shader that declares them reads them. (Module objects,
// not hook results: React's compiler rightly refuses mutation of those.)

/** shared by every pour shader (SHARED_PARS in glsl.ts) */
export const shared = {
  uLights: { value: new THREE.Vector4(0, 0, 0, 0.12) },
  uSweep: { value: new THREE.Vector4(0, 0, 0.09, 0) },
  uViewport: { value: new THREE.Vector4(0, 0, 1, 1) },
  /** the sweep strip's direction and frame (from uSweep.x, set per frame) */
  uSweepDir: { value: new THREE.Vector3(0, 0, 1) },
  uSweepRight: { value: new THREE.Vector3(-1, 0, 0) },
  uSweepUp: { value: new THREE.Vector3(0, 1, 0) },
  /** 1: drawing to the screen (tone map, sRGB, dither); 0: into the refraction buffer (linear) */
  uScreen: { value: 1 },
  /** the stage's exposure (our shaders tone map themselves: glsl.ts OUTPUT) */
  uExposure: { value: 1 },
  /** the baked 3D noise volume every pour shader samples (noise3d.ts), set when the scene mounts */
  uNoise: { value: null as THREE.Data3DTexture | null },
  /** the refraction buffer (mid/high); null on low */
  uRefraction: { value: null as THREE.Texture | null },
};

/** per-material state the scene drives */
export const drive = {
  /** svh of scroll (pourView.s), for shaders that move with it */
  uS: { value: 0 },
  /** the glow on the back wall behind the glass */
  uGlow: { value: 0 },
  /** studio floor: x shadow strength, y caustic strength, z unused, w the liquid's top (y) */
  uShadow: { value: new THREE.Vector4(0.3, 0.6, 0, 0) },
  uCaustic: { value: new THREE.Color(1, 0.97, 0.9) },
  /** the liquid's colour, for the floor's reflection of the glass */
  uColumn: { value: new THREE.Color(0, 0, 0) },
  /** condensation on the glass, 0..1, and the liquid's top (y) */
  uCondense: { value: 0 },
  uFill: { value: 0 },
  /** the lens: centre (drawing-buffer px), radius px */
  uIris: { value: new THREE.Vector3(0, 0, 1e5) },
  /** x vignette, y grain, z time, w dpr */
  uFinish: { value: new THREE.Vector4(0, 0, 0, 1) },
  /** x: 0..1 rise of the page's background, y: s */
  uCurtain: { value: new THREE.Vector2(0, 0) },
  /** the pour camera's projection × view (shaders that project a point of their own: the ice) */
  uViewProj: { value: new THREE.Matrix4() },
  /** the drink: x surface height (glass-local y), y the surface's radius, z the meniscus's height, w 0..1 how much is milk */
  uDrink: { value: new THREE.Vector4(0, 0, 0, 1) },
  /** the surface's agitation: xy where a stream plunges (local xz), z its rings, w the swell */
  uRipple: { value: new THREE.Vector4(0, 0, 0, 0) },
  /** the ice for the drink's shader (contact with the glass, the waterline): inverse pose, and [half x, y, z, round] (round < 0: absent) */
  uIceInv: { value: Array.from({ length: 6 }, () => new THREE.Matrix4()) },
  uIceDim: { value: Array.from({ length: 6 }, () => new THREE.Vector4(0, 0, 0, -1)) },
  /** the espresso in the drink: x presence 0..1, y svh since it landed, z swirl (rad), w settle 0..1 (after the pour) */
  uEsp: { value: new THREE.Vector4(0, 0, 0, 0) },
  /** xy where it lands (local xz), z the caramel layer's depth under the surface, w the drink's height (level − floor) */
  uEspShape: { value: new THREE.Vector4(0, 0, 0, 0) },
  /** 0..1: how much of the drink round the floating ice is coffee (the ice takes its colour) */
  uCoffee: { value: 0 },
};

/**
 * The quality tier, as uniforms (round 4): every material reads these same
 * objects, the scene writes them when the tier changes — stepping down never
 * builds a program, so it cannot hitch.
 */
export const tier = {
  /** 1 on mid/high: the refraction buffer is drawn (glass and ice sample it) */
  uHasRefraction: { value: 1 },
  /** high: the glass's chromatic aberration */
  uCA: { value: 0 },
  /** samples along the eye's ray into the drink: low 2, mid 3, high 4 */
  uSteps: { value: 4 },
  /** ...and into the refraction buffer, where the drink is only seen through the glass's thick edges, blurred */
  uBufSteps: { value: 2 },
};

/** render targets the scene owns (the precompile binds the buffer once) */
export const targets = {
  refraction: null as THREE.WebGLRenderTarget | null,
  /** mid/high: the studio, drawn once a frame at the buffer's size (refraction.tsx) */
  studio: null as THREE.WebGLRenderTarget | null,
  /** its size, as a share of the drawing buffer, phones and desktop alike (refraction.tsx `bufferSize`
   * caps it). Round 6: desktop 0.6 → 0.5, the same look and a third fewer pixels in the pass */
  scale: 0.5,
};

/** the targets' longest side never passes this: a DPR 2 desktop would otherwise pay for 1440 × 900 */
const MAX_SIDE = 1024;

/** the targets' size for a drawing buffer (`scale` of it, capped): the passes and the precompile agree */
export function bufferSize(drawing: THREE.Vector2, scale: number, out: THREE.Vector2) {
  const k = Math.min(scale, MAX_SIDE / Math.max(drawing.x, drawing.y, 1));
  return out.set(Math.max(2, Math.round(drawing.x * k)), Math.max(2, Math.round(drawing.y * k)));
}

/** the pour View's box on screen as the scene measured it this frame (pour-scene.tsx, priority −1) */
export const viewBox = { width: 0, height: 0 };

/** layer of everything the refraction buffer sees (the main pass sees layer 0 as usual) */
export const REFRACT_LAYER = 1;
/** mid/high: the studio's own layer — only its half-size target's pass draws it (studio.tsx, refraction.tsx) */
export const STUDIO_LAYER = 2;

/** mid/high: the studio's picture this frame (refraction.tsx draws it, studio.tsx `StudioImage` shows it) */
export const studioMap = { value: null as THREE.Texture | null };

const viewport = new THREE.Vector4();
/**
 * onBeforeRender for the first meshes the View draws (the lens mask, the studio): the View has just set
 * its viewport, and the shaders that sample a screen-space buffer need it. Only on screen — inside a
 * render target the viewport is the target's.
 */
export function captureViewport(gl: THREE.WebGLRenderer) {
  if (gl.getRenderTarget() !== null) return;
  gl.getCurrentViewport(viewport);
  shared.uViewport.value.copy(viewport);
}

export function sharedUniforms<T extends Record<string, THREE.IUniform>>(own: T) {
  return { ...own, ...shared };
}
