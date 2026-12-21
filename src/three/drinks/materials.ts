import * as THREE from "three";

import { DEW, type DewUniforms } from "./dew";
import { MIRROR, STUDIO } from "./studio";

// The drinks' materials: the GLBs' own, with a few lines added to three's shaders.
//   clip   the giraffe's muzzle covers the part of the cup it holds
//   grow   a layer opens from a thin slab, where a kanji stroke slid in, to its full height
//   wave   the printed wave sweeps around the paper cup (base picture + the wave's mask)
//   dim    a cup at the side of a phone's ring stands in less light
//   liquid the drink behind the plastic: its side has no shine of its own and deepens towards the edges
//   gloss  wet or glossy (the ice, the chocolate): the studio's lights are mirrored in it
// The clear plastic is ours: the GLB's transmission would draw the whole scene twice a frame.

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

type Patch = { dim: DimUniforms; clip?: boolean; grow?: GrowUniforms; wave?: WaveUniforms; liquid?: boolean; gloss?: number };

/** the last step, on the colour that goes to the screen: a warm shade */
const DIM = /* glsl */ `#include <colorspace_fragment>
gl_FragColor.rgb *= mix(vec3(1.0), vec3(0.72, 0.66, 0.64), uDim);`;

export function patch<M extends THREE.MeshStandardMaterial>(material: M, { dim, clip, grow, wave, liquid, gloss }: Patch): M {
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
    if (liquid) {
      // in the drink's picture the side lies under the surface (scripts/cups/geometry.py: side_uv, disc_uv).
      // The cup's ledges are the plastic's to show: the drink behind them is one smooth wall
      vs = vs.replace(
        "#include <beginnormal_vertex>",
        "#include <beginnormal_vertex>\nif (uv.y > 0.6667) objectNormal = normalize(vec3(position.x, 0.0, position.z));",
      );
      fs = fs
        .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nfloat wallSide = step(0.6667, vMapUv.y);\nroughnessFactor = mix(roughnessFactor, 1.0, wallSide);")
        .replace(
          "#include <opaque_fragment>",
          `float inward = clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0);
          vec3 deep = outgoingLight * outgoingLight / max(max(outgoingLight.r, max(outgoingLight.g, outgoingLight.b)), 1e-3);
          outgoingLight = mix(outgoingLight, deep * 0.8, wallSide * 0.8 * pow(1.0 - inward, 2.6));
          #include <opaque_fragment>`,
        );
    }
    if (gloss) {
      fs = fs
        .replace("#include <common>", `#include <common>\n${STUDIO}\n${MIRROR}`)
        .replace(
          "#include <opaque_fragment>",
          `vec3 toEye = normalize(vViewPosition);
          outgoingLight += ${gloss.toFixed(2)} * (0.05 + mirror(abs(dot(toEye, normal)))) * studio(inverseTransformDirection(reflect(-toEye, normal), viewMatrix));
          #include <opaque_fragment>`,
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
  const key = `drinks${clip ? "-clip" : ""}${grow ? "-grow" : ""}${wave ? "-wave" : ""}${liquid ? "-liquid" : ""}${gloss ? `-gloss${gloss}` : ""}`;
  material.customProgramCacheKey = () => key;
  return material;
}

/**
 * The clear plastic (PET). Its light is ours alone (studio.ts), not three's: no environment look-up, so it is
 * cheap, and its highlights are tall soft bands on every tier. It is drawn in display colours, premultiplied:
 * reflections add their light, the plastic itself is a pale haze, denser at the edges, the rim and the foot,
 * where one looks through more of it.
 * @param thin one skin (the lite cups) instead of a closed wall
 * @param dew the drops on a cold cup; the lid has none
 */
export function plastic(thin: boolean, dim: DimUniforms, dew: DewUniforms | null): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    name: dew ? "drinks-plastic-dew" : "drinks-plastic",
    uniforms: { ...dim, uOpacity: { value: 1 }, ...dew },
    vertexShader: /* glsl */ `
      varying vec3 vCup; varying vec3 vCupNormal; varying vec3 vWorld; varying vec3 vNormalW;
      void main() {
        vCup = position; vCupNormal = normal;
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        vNormalW = mat3(modelMatrix) * normal;
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uDim; uniform float uOpacity;
      varying vec3 vCup; varying vec3 vCupNormal; varying vec3 vWorld; varying vec3 vNormalW;
      ${STUDIO}
      ${MIRROR}
      ${dew ? DEW : ""}
      void main() {
        vec3 n = normalize(vNormalW) * (gl_FrontFacing ? 1.0 : -1.0);
        vec3 look = normalize(vWorld - cameraPosition);
        float facing = abs(dot(look, n));
        // edge-on, one looks along the wall: pale, with a brighter line at the very edge
        float edge = pow(1.0 - facing, 3.0);
        float haze = 0.018 + 0.34 * edge;
        // the rolled lip and the thick foot
        float thick = ${dew ? "smoothstep(12.25, 12.6, vCup.y) + (1.0 - smoothstep(0.38, 0.7, vCup.y))" : "0.35"};
        haze += thick * (0.05 + 0.16 * edge);
        // two walls, two reflections: the inner one a little weaker, bent the other way
        float light = studio(reflect(look, n)) * (0.20 + 0.80 * mirror(facing));
        light += studio(reflect(look, normalize(n * vec3(0.94, 1.0, 1.0) + vec3(0.0, 0.10, 0.0)))) * 0.05;
        light += thick * 0.16 * studio(reflect(look, normalize(vec3(-n.x, n.y + 0.4, n.z))));
        float shade = 0.0;
        ${
          dew
            ? /* glsl */ `
        if (gl_FrontFacing && dot(vCupNormal.xz, vCup.xz) > 0.0 && uDew > 0.0) {
          vec3 drop = dewAt(vCup);
          if (drop.z > 0.001) {
            // the cup only turns about its own axis: its turn takes the drop's slope along
            vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), n));
            vec3 high = cross(n, right);
            vec3 wet = normalize(n + right * drop.x + high * drop.y);
            // a drop is a lens: it shows the room upside down, dark above, light below
            float lens = clamp(0.5 - 0.62 * drop.y - 0.12 * drop.x, 0.0, 1.0);
            float rim = smoothstep(0.35, 1.25, length(drop.xy));
            light = mix(light, light * 0.6 + studio(reflect(look, wet)) * (0.06 + 0.5 * mirror(abs(dot(look, wet)))), drop.z);
            light += drop.z * (0.10 * smoothstep(0.5, 1.0, lens) + 0.6 * pow(max(0.0, dot(wet, normalize(vec3(-0.52, 0.62, 0.72)))), 90.0));
            shade = drop.z * (0.085 * smoothstep(0.55, 0.05, lens) + 0.045 * rim);
          }
        }`
            : ""
        }
        float shine = 1.0 - exp(-1.5 * light);
        float cover = clamp(haze + shade, 0.0, 1.0);
        vec3 color = vec3(0.97, 0.95, 0.93) * haze + vec3(1.0, 0.99, 0.97) * shine * (1.0 - 0.5 * haze);
        float alpha = clamp(cover + shine * 0.55, 0.0, 1.0);
        gl_FragColor = vec4(min(color, vec3(alpha + (1.0 - alpha) * shine)) * mix(vec3(1.0), vec3(0.72, 0.66, 0.64), uDim), alpha) * uOpacity;
      }`,
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
    toneMapped: false,
    side: thin ? THREE.DoubleSide : THREE.FrontSide,
    forceSinglePass: true,
  });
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
