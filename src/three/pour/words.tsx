import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";

import { DISPLAY_FONT_FAMILY } from "@/lib/boot-fonts";
import { pourPlan, pourSteps, pourView, type PourBeatId } from "@/lib/pour-plan";

import { wordSlideAt } from "./choreo";
import { applyCameraPose, cameraPoseAt, newCameraPose } from "./framing";
import { GLASS } from "./glass-shape";
import { OUTPUT, rawMaterial, SHARED_PARS } from "./glsl";
import { REFRACT_LAYER, sharedUniforms, viewBox } from "./shared";

// The beat words, drawn in the studio: big display type standing on the back
// wall behind the glass, over its rim — like a masthead behind a cover's
// subject: the glass hides and bends their feet. Quiet, tone-on-tone:
// the ice and the streams that fall in front of them stay the brightest
// things on screen. Centred on the glass, as wide as the screen allows, then
// fitted: across its whole window, with the camera's life, every word stays
// inside the screen with a safe margin. It
// stays put in 3D (the camera's moves give it a little parallax), rises
// through a line mask and leaves upward, with the DOM words' eases. The DOM
// keeps the same words for screen readers (and shows them on low).

const FONT = `400 200px ${DISPLAY_FONT_FAMILY}, sans-serif`;

/** the plane the words stand on: behind the glass, in front of the sweep's cove (which would hide their feet) */
const WORD_Z = -1.3;

/** each word's text spans this share of the screen's width (then the safe frame may shrink it) */
const WORD_SHARE = { portrait: 0.86, landscape: 0.42 };
/** the words' baseline sits this far under the rim's centre line (share of the row's height): the glass bends their feet */
const WORD_DIP = 0.07;
/** where the baseline is drawn in a row (share of the row's height from its top) */
const BASELINE = 0.74;
/** every word stays this far inside the screen (share of its width / height) */
const SAFE = 0.06;
/** quiet, tone-on-tone: the page's light tone at this opacity over the dark studio (the streams stay the brightest things) */
const WORD_ALPHA = 0.3;

const vertexShader = /* glsl */ `
  in vec3 position;
  in vec2 uv;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
  }
`;

// the light tone at a low opacity, display-exact (no tone mapping): a pale tone of the wall behind it
const fragmentShader = /* glsl */ `
  ${SHARED_PARS}
  ${OUTPUT}
  uniform sampler2D uAtlas;
  uniform vec3 uRow;     // x: row start (v), y: row height (v), z: slide (−1 below → 0 → +1 above)
  uniform vec3 uColor;
  uniform float uDim;
  varying vec2 vUv;
  void main() {
    float y = vUv.y - 1.12 * uRow.z;
    if (y < 0.0 || y > 1.0) discard;
    float a = texture2D(uAtlas, vec2(vUv.x, uRow.x + y * uRow.y)).a;
    if (a < 0.002) discard;
    gl_FragColor = pourOutDisplay(uColor, a * uDim);
  }
`;

type WordMesh = { id: PourBeatId; mesh: THREE.Mesh; material: THREE.ShaderMaterial; aspect: number };

function buildAtlas(width: number) {
  const rowH = Math.round(width * 0.3);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = rowH * pourSteps.length;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no 2D canvas for the pour's words");
  ctx.font = FONT;
  // one font size for all three (as the DOM's): the longest fills 94% of a row's width, and short
  // words stop at the row's height, or their ink would be cut and bleed into the next row
  const ink = pourSteps.map((st) => ctx.measureText(st.word));
  const px =
    200 *
    Math.min(
      (width * 0.94) / Math.max(...ink.map((m) => m.width)),
      (rowH * BASELINE * 0.94) / Math.max(1, ...ink.map((m) => m.actualBoundingBoxAscent)),
      (rowH * (1 - BASELINE) * 0.94) / Math.max(1, ...ink.map((m) => m.actualBoundingBoxDescent)),
    );
  ctx.font = FONT.replace("200px", `${px.toFixed(1)}px`);
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  const rows = pourSteps.map((st, i) => {
    const m = ctx.measureText(st.word);
    // baseline low in the row: room above for the cap height, below for descenders
    ctx.fillText(st.word, width / 2, rowH * i + rowH * BASELINE);
    return {
      id: st.id,
      textWidth: m.width / width,
      // the ink's reach above and below the baseline (share of the row's height): what must stay on screen
      ascent: Math.min(BASELINE, m.actualBoundingBoxAscent / rowH),
      descent: Math.min(1 - BASELINE, m.actualBoundingBoxDescent / rowH),
    };
  });
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 8;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.needsUpdate = true;
  return { texture, rows, rowH, width };
}

const camera = new THREE.PerspectiveCamera();
const pose = newCameraPose();
const ndc = new THREE.Vector3();
const ray = new THREE.Vector3();
const corner = new THREE.Vector3();

/** frame the camera as it is at s (no lens: the words are never on screen during the dive) */
function cameraAt(s: number, aspect: number) {
  cameraPoseAt(s, aspect, null, null, pose);
  applyCameraPose(camera, pose, aspect);
}

/** the point of the words' plane under screen point (x, y) in NDC */
function onWall(x: number, y: number, out: THREE.Vector3) {
  ray.set(x, y, 0.5).unproject(camera).sub(camera.position).normalize();
  return out.copy(camera.position).addScaledVector(ray, (WORD_Z - camera.position.z) / ray.z);
}

type Fit = { x: number; y: number; z: number; width: number; height: number };
type Row = { id: PourBeatId; textWidth: number; ascent: number; descent: number };

const baseline = new THREE.Vector3();

/**
 * Place the three words for this aspect: centred on the glass, their baseline
 * just under the rim (the glass bends their feet), each spanning WORD_SHARE of
 * the width — then shrunk about that baseline until its ink stays SAFE inside
 * the screen across its whole window (the camera moves a little meanwhile).
 */
function placeWords(aspect: number, rows: Row[], rowAspect: number): Map<PourBeatId, Fit> {
  const portrait = aspect < 0.9;
  const fits = new Map<PourBeatId, Fit>();
  const lim = 1 - 2 * SAFE;
  for (const row of rows) {
    const [a, b, c, d] = pourPlan.words[row.id];
    // its anchor: where the rim's centre is on screen at the middle of its window, carried back to the wall
    cameraAt((b + c) / 2, aspect);
    ndc.set(0, GLASS.height, 0).project(camera);
    const left = onWall(-1, ndc.y, new THREE.Vector3());
    const right = onWall(1, ndc.y, new THREE.Vector3());
    const frameWidth = left.distanceTo(right);
    let width = (frameWidth * WORD_SHARE[portrait ? "portrait" : "landscape"]) / row.textWidth;
    let height = width / rowAspect;
    const anchor = onWall(ndc.x, ndc.y, new THREE.Vector3());
    const base = { x: anchor.x, y: anchor.y - WORD_DIP * height };
    // the largest scale (≤ 1) about the baseline that keeps the ink inside the safe frame at every moment it shows
    let k = 1;
    for (let s = a; s <= d; s += 3) {
      cameraAt(s, aspect);
      const b0 = baseline.set(base.x, base.y, WORD_Z).project(camera);
      const bx = b0.x;
      const by = b0.y;
      for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
        const y = sy > 0 ? row.ascent * height : -row.descent * height;
        corner.set(base.x + (sx * width * row.textWidth) / 2, base.y + y, WORD_Z).project(camera);
        for (const [cc, m] of [[corner.x, bx], [corner.y, by]] as const) {
          const dc = cc - m;
          if (Math.abs(dc) < 1e-6) continue;
          const room = (dc > 0 ? lim - m : -lim - m) / dc;
          k = Math.min(k, Math.max(0.2, room));
        }
      }
    }
    width *= k;
    height *= k;
    // the quad's middle sits (0.5 − (1 − BASELINE)) of its height above the baseline
    fits.set(row.id, { x: base.x, y: base.y + (BASELINE - 0.5) * height, z: WORD_Z, width, height });
  }
  return fits;
}

/** the atlas is drawn once: wait for the display face (never a fallback font baked into the texture) */
export function Words({ atlasWidth }: { atlasWidth: number }) {
  const [ready, setReady] = useState(() => document.fonts.check(FONT));
  useEffect(() => {
    if (ready) return;
    let alive = true;
    const done = () => {
      if (alive) setReady(true);
    };
    document.fonts.load(FONT).then(done, done);
    return () => {
      alive = false;
    };
  }, [ready]);
  return ready ? <WordsInWall atlasWidth={atlasWidth} /> : null;
}

function WordsInWall({ atlasWidth }: { atlasWidth: number }) {
  const groupRef = useRef<THREE.Group>(null);
  const atlas = useMemo(() => buildAtlas(atlasWidth), [atlasWidth]);
  const words = useMemo<WordMesh[]>(() => {
    const plane = new THREE.PlaneGeometry(1, 1);
    return atlas.rows.map((row, i) => {
      const material = rawMaterial({
        vertexShader,
        fragmentShader,
        uniforms: sharedUniforms({
          uAtlas: { value: atlas.texture },
          uRow: { value: new THREE.Vector3(1 - (i + 1) / atlas.rows.length, 1 / atlas.rows.length, -1) },
          uColor: { value: new THREE.Color(0xf7f7f7) },
          uDim: { value: WORD_ALPHA },
        }),
        transparent: true,
        depthWrite: false,
      });
      material.name = "pour-words";
      const mesh = new THREE.Mesh(plane, material);
      mesh.renderOrder = -5;
      mesh.frustumCulled = false;
      mesh.layers.enable(REFRACT_LAYER);
      mesh.userData.word = row.id;
      return { id: row.id, mesh, material, aspect: atlas.width / atlas.rowH };
    });
  }, [atlas]);

  useEffect(
    () => () => {
      atlas.texture.dispose();
      for (const w of words) w.material.dispose();
      words[0]?.mesh.geometry.dispose();
    },
    [atlas, words],
  );

  // the aspect the words were placed for: placed again when the View's box changes (a real resize or a
  // rotation). (Round 5: this read useThree's size, which inside drei's View portal is not updated on a
  // resize — after one the words kept the old screen's layout, too big or too small.)
  const placedFor = useRef(0);

  // per frame through the group's ref (the memo's objects are React's to keep, not ours to mutate)
  useFrame(() => {
    const group = groupRef.current;
    if (!group) return;
    if (viewBox.height > 0) {
      const aspect = viewBox.width / viewBox.height;
      if (Math.abs(aspect - placedFor.current) > 1e-3) {
        placedFor.current = aspect;
        const fits = placeWords(aspect, atlas.rows, atlas.width / atlas.rowH);
        for (const child of group.children) {
          const fit = fits.get(child.userData.word as PourBeatId);
          if (!fit) continue;
          child.position.set(fit.x, fit.y, fit.z);
          child.scale.set(fit.width, fit.height, 1);
        }
      }
    }
    const s = pourView.s;
    for (const child of group.children) {
      const id = child.userData.word as PourBeatId | undefined;
      if (!id) continue;
      const [a, , , d] = pourPlan.words[id];
      const on = s > a - 1 && s < d + 1;
      child.visible = on;
      if (on) ((child as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>).material.uniforms.uRow.value as THREE.Vector3).z = wordSlideAt(s, id);
    }
  });

  return (
    <group ref={groupRef}>
      {words.map((w) => (
        <primitive key={w.id} object={w.mesh} />
      ))}
    </group>
  );
}
