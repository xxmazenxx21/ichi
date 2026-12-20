import * as THREE from "three";

// The drinks' materials: the GLBs' own, with a few lines added to three's shaders.
//   clip   the giraffe's muzzle covers the part of the cup it holds
//   grow   a layer opens from a thin slab, where a kanji stroke slid in, to its full height
//   wave   the printed wave sweeps around the paper cup (base picture + the wave's mask)
//   dim    a cup at the side of a phone's ring stands in less light
// The clear plastic is ours: the GLB's transmission would draw the whole scene twice a frame.
// Thin PET hardly bends light, so reflections and a pale edge are all there is to see.

/** the inner wall, nearly straight: radius (cm) at a height; a layer squeezed flat keeps to it */
const WALL = /* glsl */ `float wallAt(float y) { return 3.17 + 0.084 * clamp(y, 0.5, 11.5); }`;

/** shared by everything the giraffe can hold: centre and 1/radius in canvas pixels; z = 0 is off */
export const muzzle: THREE.IUniform<THREE.Vector4> = { value: new THREE.Vector4() };

export type GrowUniforms = {
  /** 0 → 1 */
  uGrow: THREE.IUniform<number>;
  /** the height it opens from, cm */
  uAt: THREE.IUniform<number>;
  /** 1 = still the white of the stroke */
  uWhite: THREE.IUniform<number>;
};
export type WaveUniforms = {
  uBase: THREE.IUniform<THREE.Texture>;
  uMask: THREE.IUniform<THREE.Texture>;
  /** 0 = no wave, 1 = all the way around */
  uSweep: THREE.IUniform<number>;
  uMustard: THREE.IUniform<THREE.Color>;
};

/** one per drink: 0 = itself, 1 = dimmed */
export type DimUniforms = { uDim: THREE.IUniform<number> };

type Patch = { dim: DimUniforms; clip?: boolean; grow?: GrowUniforms; wave?: WaveUniforms };

/** the last step, on the colour that goes to the screen: a warm shade */
const DIM = /* glsl */ `#include <colorspace_fragment>
gl_FragColor.rgb *= mix(vec3(1.0), vec3(0.72, 0.66, 0.64), uDim);`;

export function patch<M extends THREE.MeshStandardMaterial>(material: M, { dim, clip, grow, wave }: Patch): M {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, dim, clip ? { uMuzzle: muzzle } : {}, grow, wave);
    let { vertexShader: vs, fragmentShader: fs } = shader;
    fs = fs.replace("#include <common>", "#include <common>\nuniform float uDim;").replace("#include <colorspace_fragment>", DIM);
    if (grow) {
      vs = vs
        .replace("#include <common>", `#include <common>\nuniform float uGrow; uniform float uAt;\n${WALL}`)
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
          float y0 = transformed.y;
          transformed.y = uAt + (y0 - uAt) * uGrow;
          transformed.xz *= wallAt(transformed.y) / wallAt(y0);`,
        );
      fs = fs
        .replace("#include <common>", "#include <common>\nuniform float uWhite;")
        .replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.92), uWhite);");
    }
    if (wave) {
      vs = vs
        .replace("#include <common>", "#include <common>\nvarying vec2 vWrap; varying vec3 vCup;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvWrap = uv; vCup = position;");
      fs = fs
        .replace(
          "#include <common>",
          `#include <common>
          uniform sampler2D uBase; uniform sampler2D uMask; uniform float uSweep; uniform vec3 uMustard;
          varying vec2 vWrap; varying vec3 vCup;`,
        )
        .replace(
          "#include <map_fragment>",
          // the wave's own order: from under the logo around the cup's right side, behind it, and back to
          // the top left. Over the logo the two ends share an angle: the upper one is the end
          `float angle = degrees(atan(vCup.x, vCup.z));
          if (angle < -52.0 || (angle < 14.0 && vCup.y > 6.4)) angle += 360.0;
          float order = (angle + 52.0) / 424.0;
          float shown = uSweep >= 1.0 ? 1.0 : 1.0 - smoothstep(uSweep * 1.03 - 0.03, uSweep * 1.03, order);
          diffuseColor.rgb = mix(texture2D(uBase, vWrap).rgb, uMustard, texture2D(uMask, vWrap).r * shown);`,
        );
    }
    if (clip) {
      fs = fs
        .replace("#include <common>", "#include <common>\nuniform vec4 uMuzzle;")
        .replace(
          "#include <clipping_planes_fragment>",
          "#include <clipping_planes_fragment>\nif (uMuzzle.z > 0.0 && length((gl_FragCoord.xy - uMuzzle.xy) * uMuzzle.zw) < 1.0) discard;",
        );
    }
    shader.vertexShader = vs;
    shader.fragmentShader = fs;
  };
  const key = `drinks${clip ? "-clip" : ""}${grow ? "-grow" : ""}${wave ? "-wave" : ""}`;
  material.customProgramCacheKey = () => key;
  return material;
}

/** @param thin one skin (the lite cups) instead of a closed wall */
export function plastic(thin: boolean, dim: DimUniforms): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    name: "plastic",
    color: 0xf4efe9,
    roughness: 0.07,
    transparent: true,
    depthWrite: false,
    side: thin ? THREE.DoubleSide : THREE.FrontSide,
    forceSinglePass: true,
  });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, dim);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float uDim;")
      .replace("#include <colorspace_fragment>", DIM)
      .replace(
        "#include <opaque_fragment>",
        // reflections add their own light; the plastic itself is only a haze, denser where it is seen edge-on
        `float facing = abs(dot(normalize(vViewPosition), normal));
        float haze = mix(0.035, 0.42, pow(1.0 - facing, 2.6));
        vec3 shine = reflectedLight.directSpecular + reflectedLight.indirectSpecular;
        float glint = clamp(max(shine.r, max(shine.g, shine.b)), 0.0, 1.0);
        float cover = haze + glint * (1.0 - haze);
        gl_FragColor = vec4((diffuseColor.rgb * 0.62 * haze + shine) / max(cover, 1e-3), cover * opacity);`,
      );
  };
  material.customProgramCacheKey = () => "drinks-plastic";
  return material;
}

/** the soft shadow the cup stands on */
export function shadowMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    name: "drinks-shadow",
    uniforms: { uColor: { value: new THREE.Color("#2a1410") }, uOpacity: { value: 0 } },
    vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform float uOpacity; varying vec2 vUv;
      void main() {
        float d = clamp(1.0 - length(vUv), 0.0, 1.0);
        gl_FragColor = vec4(uColor, uOpacity * d * d * (3.0 - 2.0 * d));
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  });
}
