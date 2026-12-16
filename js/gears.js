import { GLTFLoader } from "https://unpkg.com/three@0.122.0/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "https://unpkg.com/three@0.122.0/examples/jsm/libs/meshopt_decoder.module.js";

// Each demo ships one GLB with the two gears in their local coordinate systems.
export async function loadGears(url, { download, stage }) {
    const buffer = await download(url);
    await stage("Assembling gears", "Preparing the 3D view", "Rendering");
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    let model;
    try {
        model = await new Promise((resolve, reject) => {
            loader.parse(buffer, "", resolve, reject);
        });
    } catch (cause) {
        throw new Error("The downloaded gear model couldn’t be opened. Please try again.", { cause });
    }
    const ball = model.scene.getObjectByName("ball");
    const pinion = model.scene.getObjectByName("pinion");
    if (!ball?.isMesh || !pinion?.isMesh) throw new Error("The model is missing a gear.");
    return { ball: ball.geometry, pinion: pinion.geometry };
}
