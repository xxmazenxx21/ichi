import { createRoot, extend, type ReconcilerRoot, type RenderProps } from "@react-three/fiber";
import { Component, Suspense, useInsertionEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { Group, InstancedMesh, Mesh, MeshBasicMaterial, OrthographicCamera, PerspectiveCamera, ShaderMaterial } from "three";

// Our own <Canvas> (R3F's createRoot, the documented custom-canvas route).
//
// Why not R3F's <Canvas>: it registers the whole THREE namespace as JSX
// elements (`extend(THREE)`), which keeps every three class in the bundle —
// tree-shaking cannot remove a namespace passed around as a value. Here only
// the classes that are really rendered as JSX are registered: ours (mesh,
// shaderMaterial, primitive is built in) and what drei's View,
// ContactShadows and PerspectiveCamera render inside. A new JSX element in a
// later scene must be added to this list (R3F throws a clear error if not).
// No pointer-event manager either: nothing in the 3D is clicked (the canvas
// has pointer-events: none; the model's look-at reads window events).
extend({ Group, InstancedMesh, Mesh, MeshBasicMaterial, OrthographicCamera, PerspectiveCamera, ShaderMaterial });

type StageRootProps = Omit<RenderProps<HTMLCanvasElement>, "size"> & {
  className?: string;
  children: ReactNode;
  /** an error inside the 3D tree (or the model failing to load) */
  onError: (error: unknown) => void;
};

type Live = {
  root: ReconcilerRoot<HTMLCanvasElement> | null;
  size: { width: number; height: number; top: number; left: number } | null;
  props: Omit<StageRootProps, "className"> | null;
};

/** (re)configure the root and render into it; a no-op until the canvas has a size */
function draw(canvas: HTMLCanvasElement | null, live: Live) {
  if (!canvas || !live.size || !live.props) return;
  live.root ??= createRoot(canvas);
  const { children, onError, ...config } = live.props;
  void live.root.configure({ ...config, size: live.size });
  live.root.render(
    <RootBoundary onError={onError}>
      <Suspense fallback={null}>{children}</Suspense>
    </RootBoundary>,
  );
}

export function StageRoot({ className, ...props }: StageRootProps) {
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const liveRef = useRef<Live>({ root: null, size: null, props: null });

  // Released only on final removal: insertion effects are not replayed by
  // StrictMode, and unmounting a root forces its WebGL context lost, so a
  // replayed cleanup would leave the canvas with a dead context.
  useInsertionEffect(() => {
    const live = liveRef.current;
    return () => {
      live.root?.unmount();
      live.root = null;
    };
  }, []);

  // every render: props are cheap to diff inside R3F
  useLayoutEffect(() => {
    liveRef.current.props = props;
    draw(canvasRef.current, liveRef.current);
  });

  // Follow the BOX, never the canvas: R3F's gl.setSize(w, h, updateStyle)
  // writes the size as inline px onto the <canvas>, so after the first frame
  // the canvas no longer follows its container and an observer on it never
  // fires again. That was the "blank hero after a resize": R3F kept its first
  // size, so every View's scissor and on-screen test used stale numbers (R3F's
  // own <Canvas> measures a wrapper div for the same reason). The box is
  // 100% of .stage-canvas (100lvh): the phone URL bar never resizes it.
  useLayoutEffect(() => {
    const box = boxRef.current;
    const canvas = canvasRef.current;
    const live = liveRef.current;
    if (!box || !canvas) return;
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      const prev = live.size;
      if (width === 0 || height === 0 || (prev && prev.width === width && prev.height === height)) return;
      live.size = { width, height, top: 0, left: 0 };
      draw(canvas, live);
    });
    ro.observe(box);
    return () => ro.disconnect();
  }, []);

  return (
    <div ref={boxRef} className={className} style={{ width: "100%", height: "100%", overflow: "hidden" }}>
      <canvas ref={canvasRef} style={{ display: "block" }} />
    </div>
  );
}

class RootBoundary extends Component<{ onError: (error: unknown) => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    this.props.onError(error);
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}
