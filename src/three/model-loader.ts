import { LoaderUtils } from "three";
import { GLTFLoader, type GLTF } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

import { takeModelPreload } from "./model-preload";

// How every GLB on the page loads (cafe-media §6): three's GLTFLoader with
// three's meshopt decoder, which ships its wasm inline — no Draco decoder and
// nothing from a CDN (drei's useGLTF would set one up from gstatic).
//
// If prepare.ts already started the file (model-preload.ts), the loader parses
// those bytes instead of fetching again; otherwise it fetches as usual.

export class ModelLoader extends GLTFLoader {
  constructor() {
    super();
    // the models are meshopt-compressed (EXT_meshopt_compression + KHR_mesh_quantization)
    this.setMeshoptDecoder(MeshoptDecoder);
  }

  override load(
    url: string,
    onLoad: (gltf: GLTF) => void,
    onProgress?: (event: ProgressEvent) => void,
    onError?: (error: unknown) => void,
  ): void {
    const preload = takeModelPreload(url);
    if (!preload) {
      super.load(url, onLoad, onProgress, onError);
      return;
    }
    const unsubscribe = preload.subscribe((loaded, total) =>
      onProgress?.(new ProgressEvent("progress", { loaded, total, lengthComputable: total > 0 })),
    );
    preload.bytes.then(
      (bytes) => {
        unsubscribe();
        this.parse(bytes, LoaderUtils.extractUrlBase(url), onLoad, onError);
      },
      () => {
        unsubscribe();
        super.load(url, onLoad, onProgress, onError);
      },
    );
  }
}
