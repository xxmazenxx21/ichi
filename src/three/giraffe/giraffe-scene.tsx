import { PerspectiveCamera } from "@react-three/drei";
import { addAfterEffect, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import * as THREE from "three";

import { giraffeRects, type GiraffeLayer } from "@/data/giraffe-layers";
import { cameraAt, carrotAt, DEPTH, FOV, giraffeView, HEAD_PIVOT, MOUTH, mouthNow, popAt, type GiraffeCamera } from "@/lib/giraffe-plan";
import { stage } from "@/lib/stage";

import { attachLookInput } from "./look-input";
import { createPose, EAR_JOINT } from "./pose";
import { loadDepth, loadLayer, releaseTexture } from "./textures";

// 0b · the giraffe in 2.5D: the painting's layers as planes at different depths, in their own
// drei <View> (stage.tsx). The head and the neck bulge a little by their depth maps, in the
// vertex shader, so a turn of the head shows its form. World units are painting px, y up.
// The same few lines of shader for every layer; they are drawn back to front, without a depth buffer.

/** how far the depth maps push, at full pop-out (painting px) */
const RELIEF = { head: 95, neck: 42 } as const;
/** the neck leans from the canvas to the head */
const NECK_LEAN = 120;

const vertexShader = /* glsl */ `
  uniform sampler2D uDepth;
  uniform float uRelief;
  uniform float uLean;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec3 p = position;
    if (uRelief > 0.0) p.z += uRelief * texture2D(uDepth, uv).r;
    p.z += uLean * (1.0 - uv.y);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;
// the textures are premultiplied, and so is what the canvas expects
const fragmentShader = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uOpacity;
  varying vec2 vUv;
  void main() {
    gl_FragColor = texture2D(uMap, vUv) * uOpacity;
  }
`;

/** back to front. The frame stands before the neck, the head before the frame */
const ORDER = ["canvas", "shadow", "carrot-shadow", "neck", "frame", "ear-left", "ear-right", "head", "carrot", "crease", "mouth"] as const satisfies readonly GiraffeLayer[];

type Uniforms = {
  uMap: THREE.IUniform<THREE.Texture | null>;
  uDepth: THREE.IUniform<THREE.Texture | null>;
  uRelief: THREE.IUniform<number>;
  uLean: THREE.IUniform<number>;
  uOpacity: THREE.IUniform<number>;
};
type Layer = { mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>; uniforms: Uniforms };

/** a plane over the layer's place in the painting, around an origin (painting px) */
function plane(name: GiraffeLayer, origin: { x: number; y: number }, columns: number, rows: number): THREE.BufferGeometry {
  const [x0, y0, x1, y1] = giraffeRects[name];
  const geometry = new THREE.PlaneGeometry(x1 - x0, y1 - y0, columns, rows);
  geometry.translate((x0 + x1) / 2 - origin.x, -((y0 + y1) / 2 - origin.y), 0);
  // image bitmaps start at the top
  const uv = geometry.getAttribute("uv");
  for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
  return geometry;
}

const ORIGIN = { x: 0, y: 0 };
const GRID: Partial<Record<GiraffeLayer, [number, number]>> = { head: [36, 72], mouth: [20, 10], crease: [12, 8], neck: [14, 36] };
const PIVOT: Partial<Record<GiraffeLayer, { x: number; y: number }>> = {
  "ear-left": EAR_JOINT.left,
  "ear-right": EAR_JOINT.right,
  head: HEAD_PIVOT,
  carrot: HEAD_PIVOT,
  crease: HEAD_PIVOT,
  mouth: HEAD_PIVOT,
};

function build() {
  const root = new THREE.Group();
  const head = new THREE.Group();
  head.position.set(HEAD_PIVOT.x, -HEAD_PIVOT.y, 0);
  root.add(head);
  const layers = {} as Record<(typeof ORDER)[number], Layer>;
  ORDER.forEach((name, i) => {
    const uniforms: Uniforms = {
      uMap: { value: null },
      uDepth: { value: null },
      uRelief: { value: 0 },
      uLean: { value: 0 },
      uOpacity: { value: 1 },
    };
    const material = new THREE.ShaderMaterial({
      name: "giraffe-layer",
      vertexShader,
      fragmentShader,
      uniforms,
      transparent: true,
      premultipliedAlpha: true,
      depthTest: false,
      depthWrite: false,
    });
    const pivot = PIVOT[name];
    const mesh = new THREE.Mesh(plane(name, pivot ?? ORIGIN, ...(GRID[name] ?? [1, 1])), material);
    mesh.renderOrder = i;
    // the shader moves the vertices: the sphere three culls by would be wrong
    mesh.frustumCulled = false;
    if (pivot) {
      mesh.position.set(pivot.x - HEAD_PIVOT.x, -(pivot.y - HEAD_PIVOT.y), 0);
      head.add(mesh);
    } else root.add(mesh);
    layers[name] = { mesh, uniforms };
  });
  return { root, head, layers };
}

/** the mouth and the crease lie on the head: they take their part of its depth map */
function shareDepth(layer: Layer, name: GiraffeLayer) {
  const [hx0, hy0, hx1, hy1] = giraffeRects.head;
  const [x0, y0, x1, y1] = giraffeRects[name];
  const u = { from: (x0 - hx0) / (hx1 - hx0), size: (x1 - x0) / (hx1 - hx0) };
  const v = { from: (y0 - hy0) / (hy1 - hy0), size: (y1 - y0) / (hy1 - hy0) };
  layer.mesh.material.vertexShader = vertexShader.replace(
    "texture2D(uDepth, uv)",
    `texture2D(uDepth, vec2(${u.from.toFixed(5)}, ${v.from.toFixed(5)}) + uv * vec2(${u.size.toFixed(5)}, ${v.size.toFixed(5)}))`,
  );
}

const mouth = new THREE.Vector3();
const camera2d: GiraffeCamera = { x: 0, y: 0, zoom: 1, distance: 1, drift: 0 };

export default function GiraffeScene({ view, phone }: { view: HTMLElement; phone: boolean }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const cameraRef = useRef<THREE.PerspectiveCamera>(null);
  const rootRef = useRef<THREE.Group>(null);
  /** set once the layers are loaded, compiled and uploaded */
  const rigRef = useRef<ReturnType<typeof build> | null>(null);
  const poseRef = useRef<ReturnType<typeof createPose> | null>(null);
  const seen = useRef({ w: 0, h: 0, fold: 0 });

  useEffect(() => {
    const fold = document.querySelector<HTMLElement>(".giraffe-fold");
    const ro = new ResizeObserver(() => {
      seen.current = { w: view.clientWidth, h: view.clientHeight, fold: fold?.clientHeight ?? view.clientHeight };
    });
    ro.observe(view);
    return () => ro.disconnect();
  }, [view]);

  useEffect(() => {
    const section = view.closest("section");
    return section ? attachLookInput(section) : undefined;
  }, [view]);

  useFrame(({ scene: own }, delta) => {
    const camera = cameraRef.current;
    const { w, h, fold: foldHeight } = seen.current;
    const rig = rigRef.current;
    own.visible = rig !== null && giraffeView.onScreen;
    if (!camera || !w || !h) return;
    const s = giraffeView.s;
    cameraAt(s, giraffeView.reveal, w, h, foldHeight, camera2d);
    const { x, y, zoom, distance, drift } = camera2d;
    // the eye drifts sideways, the canvas stays where it is on screen (a shifted lens)
    camera.position.set(x + drift, -y, distance);
    camera.aspect = w / h;
    camera.near = distance * 0.05;
    camera.far = distance * 2;
    camera.setViewOffset(w, h, -drift * zoom, 0, w, h);
    if (!rig || !own.visible) return;

    const pop = popAt(s);
    poseRef.current ??= createPose();
    const pose = poseRef.current.step(delta);
    const carrot = carrotAt(s);
    const { layers, head } = rig;
    // a little form even while it hangs flat, or the first look would turn a card
    const relief = Math.max(pop, 0.3 * pose.awake);

    layers.neck.mesh.position.z = DEPTH.neck * 0.3 * pop;
    layers.neck.uniforms.uLean.value = NECK_LEAN * pop;
    layers.neck.uniforms.uRelief.value = RELIEF.neck * relief;

    head.position.z = DEPTH.ears * pop;
    head.rotation.set(-pose.pitch, pose.yaw, 0);
    const front = (DEPTH.head - DEPTH.ears) * pop;
    for (const name of ["head", "mouth", "crease"] as const) {
      layers[name].mesh.position.z = front;
      layers[name].uniforms.uRelief.value = RELIEF.head * relief;
    }
    layers["ear-left"].mesh.rotation.z = pose.earLeft;
    layers["ear-right"].mesh.rotation.z = -pose.earRight;

    mouth.set(MOUTH.x - HEAD_PIVOT.x, HEAD_PIVOT.y - MOUTH.y, front + RELIEF.head * 0.6 * relief).applyEuler(head.rotation).add(head.position);
    mouthNow.x = mouth.x;
    mouthNow.y = -mouth.y;
    mouthNow.depth = mouth.z;

    const held = layers.carrot.mesh;
    held.position.set(carrot.x, -carrot.y, (DEPTH.carrot - DEPTH.ears) * pop + RELIEF.head * 0.6 * relief);
    held.rotation.z = -carrot.turn;
    layers.carrot.uniforms.uOpacity.value = carrot.opacity;
    layers["carrot-shadow"].mesh.position.set(carrot.x, -carrot.y, 0);
    layers["carrot-shadow"].uniforms.uOpacity.value = carrot.crease;
    layers.crease.uniforms.uOpacity.value = carrot.crease;
    layers.mouth.uniforms.uOpacity.value = carrot.mouth;
    for (const name of ["carrot", "carrot-shadow", "crease", "mouth"] as const) {
      layers[name].mesh.visible = layers[name].uniforms.uOpacity.value > 0.003;
    }
  }, -1);

  // load, compile and upload in small steps, then take over from the poster
  useEffect(() => {
    let cancelled = false;
    let removeAfter: (() => void) | null = null;
    const textures: THREE.Texture[] = [];
    const rest = () => new Promise((resolve) => setTimeout(resolve, 0));
    const rig = build();
    const { layers } = rig;
    const root = rootRef.current;
    const run = async () => {
      // phones never show these close: half the pixels are enough
      const soft = new Set<GiraffeLayer>(phone ? ["canvas", "shadow", "carrot-shadow", "frame"] : []);
      const [maps, headDepth, neckDepth] = await Promise.all([
        Promise.all(ORDER.map((name) => loadLayer(name, soft.has(name) ? 1 : 2))),
        loadDepth("head"),
        loadDepth("neck"),
      ]);
      textures.push(...maps, headDepth, neckDepth);
      if (cancelled) return textures.forEach(releaseTexture);
      shareDepth(layers.mouth, "mouth");
      shareDepth(layers.crease, "crease");
      ORDER.forEach((name, i) => {
        layers[name].uniforms.uMap.value = maps[i];
        layers[name].uniforms.uDepth.value = name === "neck" ? neckDepth : headDepth;
      });
      const camera = cameraRef.current;
      if (camera) await gl.compileAsync(rig.root, camera, scene);
      for (const t of textures) {
        if (cancelled) return;
        gl.initTexture(t);
        await rest();
      }
      if (cancelled) return;
      root?.add(rig.root);
      rigRef.current = rig;
      let frames = 0;
      removeAfter = addAfterEffect(() => {
        // the second frame after it was shown has certainly been drawn
        if (++frames === 2) stage.setGiraffe("live");
      });
    };
    run().catch((error: unknown) => {
      if (cancelled) return;
      console.warn("[giraffe] the 3D layers failed, using the images:", error);
      stage.setGiraffe("images");
    });
    return () => {
      cancelled = true;
      removeAfter?.();
      rigRef.current = null;
      root?.remove(rig.root);
      textures.forEach(releaseTexture);
      for (const { mesh } of Object.values(layers)) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
    };
  }, [gl, scene, phone]);

  return (
    <>
      <PerspectiveCamera ref={cameraRef} makeDefault manual fov={FOV} />
      <group ref={rootRef} />
    </>
  );
}
