import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

// How every GLB on the page loads (cafe-media §6): three's GLTFLoader with
// three's meshopt decoder, which ships its wasm inline — no Draco decoder and
// nothing from a CDN (drei's useGLTF would set one up from gstatic).

export class ModelLoader extends GLTFLoader {
  constructor() {
    super();
    // the models are meshopt-compressed (EXT_meshopt_compression + KHR_mesh_quantization)
    this.setMeshoptDecoder(MeshoptDecoder);
  }
}
