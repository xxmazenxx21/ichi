import * as THREE from "three";

// A breath of steam over the hot chocolate: one plane facing the camera, two layers of drifting noise. Barely there.

/** cm: how wide and high, and where it begins, just under the rim */
const SIZE = { w: 8.4, h: 11, from: 11.2 } as const;

export function createSteam() {
  const uniforms = { uTime: { value: 0 }, uAmount: { value: 0 } };
  const material = new THREE.ShaderMaterial({
    name: "drinks-steam",
    uniforms,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        // upright, turned to the camera about the cup's axis
        vec4 foot = modelViewMatrix * vec4(0.0, ${SIZE.from.toFixed(1)}, 0.0, 1.0);
        gl_Position = projectionMatrix * (foot + vec4(position.x, position.y, 0.0, 0.0));
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform float uAmount; varying vec2 vUv;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float soft(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
      }
      void main() {
        float up = vUv.y;
        float x = (vUv.x - 0.5) * 2.0;
        // it wanders more the higher it gets
        x += (soft(vec2(up * 2.2 - uTime * 0.16, 3.7)) - 0.5) * 1.1 * up;
        float a = soft(vec2(x * 2.6 + 11.0, up * 2.6 - uTime * 0.30));
        float b = soft(vec2(x * 5.4 - uTime * 0.05, up * 4.6 - uTime * 0.46 + 7.0));
        float wisp = smoothstep(0.42, 0.95, a * 0.66 + b * 0.44);
        float shape = (1.0 - smoothstep(0.18, 0.62, abs(x))) * smoothstep(0.0, 0.16, up) * (1.0 - smoothstep(0.35, 1.0, up));
        gl_FragColor = vec4(1.0, 0.97, 0.94, wisp * shape * 0.34 * uAmount);
      }`,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    toneMapped: false,
  });
  const geometry = new THREE.PlaneGeometry(SIZE.w, SIZE.h).translate(0, SIZE.h / 2, 0);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = 6;
  mesh.frustumCulled = false;
  return { mesh, uniforms, dispose: () => { geometry.dispose(); material.dispose(); } };
}
