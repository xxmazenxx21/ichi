import * as THREE from "three";

// A small tileable 3D noise volume, built in code (nothing downloaded): four
// independent gradient-noise fields in RGBA, period 8 lattice cells over 32
// voxels, so it repeats seamlessly every 1.0 of texture coordinates. The
// espresso's marbling samples it a few times per raymarch step: one texture
// fetch instead of eight hashed gradients per octave (phones).

const SIZE = 32;
const PERIOD = 8;

/** a small seeded PRNG (mulberry32) */
function prng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

export function createNoiseVolume(): THREE.Data3DTexture {
  const rand = prng(0x5eec0de);
  const cells = PERIOD ** 3;
  // one unit gradient per lattice point per channel
  const grads = new Float32Array(4 * cells * 3);
  for (let i = 0; i < 4 * cells; i++) {
    const z = rand() * 2 - 1;
    const a = rand() * Math.PI * 2;
    const r = Math.sqrt(1 - z * z);
    grads[i * 3] = r * Math.cos(a);
    grads[i * 3 + 1] = r * Math.sin(a);
    grads[i * 3 + 2] = z;
  }
  const at = (ch: number, x: number, y: number, z: number) =>
    (ch * cells + (((z % PERIOD) * PERIOD + (y % PERIOD)) * PERIOD + (x % PERIOD))) * 3;

  const data = new Uint8Array(SIZE ** 3 * 4);
  const step = PERIOD / SIZE;
  for (let vz = 0; vz < SIZE; vz++) {
    for (let vy = 0; vy < SIZE; vy++) {
      for (let vx = 0; vx < SIZE; vx++) {
        const px = vx * step;
        const py = vy * step;
        const pz = vz * step;
        const ix = Math.floor(px);
        const iy = Math.floor(py);
        const iz = Math.floor(pz);
        const fx = px - ix;
        const fy = py - iy;
        const fz = pz - iz;
        const u = fade(fx);
        const v = fade(fy);
        const w = fade(fz);
        for (let ch = 0; ch < 4; ch++) {
          let acc = 0;
          for (let c = 0; c < 8; c++) {
            const cx = c & 1;
            const cy = (c >> 1) & 1;
            const cz = (c >> 2) & 1;
            const g = at(ch, ix + cx, iy + cy, iz + cz);
            const dot = grads[g] * (fx - cx) + grads[g + 1] * (fy - cy) + grads[g + 2] * (fz - cz);
            acc += dot * (cx ? u : 1 - u) * (cy ? v : 1 - v) * (cz ? w : 1 - w);
          }
          // gradient noise is within about ±0.9: map to 0..255 around 128
          data[((vz * SIZE + vy) * SIZE + vx) * 4 + ch] = Math.max(0, Math.min(255, Math.round((acc / 1.8 + 0.5) * 255)));
        }
      }
    }
  }
  const texture = new THREE.Data3DTexture(data, SIZE, SIZE, SIZE);
  texture.format = THREE.RGBAFormat;
  texture.type = THREE.UnsignedByteType;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.wrapR = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return texture;
}
