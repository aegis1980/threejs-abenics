// Open CASCADE reads the solids and tessellates them off the rendering thread.
const library = "https://cdn.jsdelivr.net/npm/occt-import-js@0.0.23/dist/";
const options = {
    linearUnit: "millimeter",
    linearDeflectionType: "absolute_value",
    linearDeflection: 0.04,
    angularDeflection: 0.26,
};

function result(request) {
    return new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

async function openCache() {
    if (!self.crypto?.subtle) return null;
    const request = indexedDB.open("abenics", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("meshes");
    return result(request);
}

async function download(name) {
    const response = await fetch("../gear_models/" + name);
    if (!response.ok) throw new Error(`${name} returned HTTP ${response.status}`);
    return { url: response.url, bytes: new Uint8Array(await response.arrayBuffer()) };
}

let importer;
async function readGear({ url, bytes }, cache, label) {
    // Key by file contents so regenerating either solid invalidates its mesh.
    let version;
    if (cache) {
        const hash = await crypto.subtle.digest("SHA-256", bytes);
        version = JSON.stringify([library, options, ...new Uint8Array(hash)]);
        const store = cache.transaction("meshes").objectStore("meshes");
        const saved = await result(store.get(url)).catch(() => null);
        if (saved?.version === version) return saved.mesh;
    }

    if (!importer) {
        self.postMessage({ status: "Loading the CAD importer…" });
        importScripts(library + "occt-import-js.js");
        importer = await occtimportjs({ locateFile: file => library + file });
    }
    self.postMessage({ status: `Preparing the ${label}…` });
    const model = importer.ReadIgesFile(bytes, options);
    if (!model.success || model.meshes.length !== 1) {
        throw new Error(`Expected one IGES solid in ${url}`);
    }
    const { attributes, index } = model.meshes[0];
    const mesh = {
        positions: new Float32Array(attributes.position.array),
        normals: new Float32Array(attributes.normal.array),
        indices: new Uint32Array(index.array),
    };
    if (cache) {
        const store = cache.transaction("meshes", "readwrite").objectStore("meshes");
        await result(store.put({ version, mesh }, url)).catch(() => {});
    }
    return mesh;
}

async function load() {
    const [cache, ballFile, pinionFile] = await Promise.all([
        openCache().catch(() => null),
        download("csg_reconstructed.iges"),
        download("mpg_corrected.iges"),
    ]);
    const pinion = await readGear(pinionFile, cache, "monopole gear");
    const ball = await readGear(ballFile, cache, "cross spherical gear");
    const buffers = [ball, pinion].flatMap(mesh => Object.values(mesh).map(array => array.buffer));
    self.postMessage({ ball, pinion }, buffers);
}

load().catch(error => self.postMessage({ error: error.message }));
