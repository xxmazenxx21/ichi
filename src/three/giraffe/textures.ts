import * as THREE from "three";

import type { GiraffeLayer } from "@/data/giraffe-layers";
import { giraffeAssets } from "@/lib/giraffe-plan";

/** decoded off the main thread, premultiplied (clean edges when filtered), AVIF first */
async function bitmap(url: string): Promise<ImageBitmap> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  return createImageBitmap(await response.blob(), { premultiplyAlpha: "premultiply", colorSpaceConversion: "none" });
}

/** the painting's own colours, untouched: no colour space, no tone mapping, so it matches the poster */
function texture(image: ImageBitmap, mipmaps: boolean): THREE.Texture {
  const t = new THREE.Texture(image);
  t.colorSpace = THREE.NoColorSpace;
  t.flipY = false;
  t.generateMipmaps = mipmaps;
  t.minFilter = mipmaps ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = mipmaps ? 4 : 1;
  t.needsUpdate = true;
  return t;
}

export async function loadLayer(name: GiraffeLayer, density: 1 | 2): Promise<THREE.Texture> {
  const base = `${giraffeAssets}/${name}-${density}x`;
  return texture(await bitmap(`${base}.avif`).catch(() => bitmap(`${base}.webp`)), true);
}

export async function loadDepth(name: "head" | "neck"): Promise<THREE.Texture> {
  return texture(await bitmap(`${giraffeAssets}/${name}-depth.webp`), false);
}

export function releaseTexture(t: THREE.Texture): void {
  (t.image as ImageBitmap | null)?.close?.();
  t.dispose();
}
