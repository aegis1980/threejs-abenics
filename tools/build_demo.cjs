// Build the two static demo assets offline. The CAD solids stay in millimetres.
const fs = require("node:fs");
const path = require("node:path");
const gltfpack = require("gltfpack");
const occtImport = require("occt-import-js");
const { STLLoader } = require("three/examples/jsm/loaders/STLLoader.js");

const root = path.resolve(__dirname, "..");
const models = path.join(root, "gear_models");

function readIges(importer, filename) {
    const model = importer.ReadIgesFile(fs.readFileSync(path.join(models, filename)), {
        linearUnit: "millimeter",
        linearDeflectionType: "absolute_value",
        linearDeflection: 0.06,
        angularDeflection: 0.33,
    });
    if (!model.success || model.meshes.length !== 1) throw new Error(`Invalid solid in ${filename}`);
    return model.meshes[0];
}

function readStl(filename) {
    const bytes = fs.readFileSync(path.join(root, "stl", filename));
    return new STLLoader().parse(bytes.buffer);
}

// Feed gltfpack an in-memory OBJ. Keep the smooth CAD normals, but let the
// original flat-shaded demo derive its face normals so vertices can be shared.
function toObj({ ball, pinion }, smooth) {
    const lines = [];
    let offset = 1; // OBJ numbering continues across objects.
    for (const [name, { attributes, index }] of Object.entries({ ball, pinion })) {
        lines.push("o " + name);
        const positions = attributes.position.array;
        for (let i = 0; i < positions.length; i += 3) {
            lines.push(`v ${positions[i]} ${positions[i + 1]} ${positions[i + 2]}`);
        }
        if (smooth) {
            const normals = attributes.normal.array;
            for (let i = 0; i < normals.length; i += 3) {
                lines.push(`vn ${normals[i]} ${normals[i + 1]} ${normals[i + 2]}`);
            }
        }
        const indices = index?.array;
        function vertex(i) {
            const id = offset + (indices ? indices[i] : i);
            return smooth ? `${id}//${id}` : id;
        }
        const count = indices ? indices.length : positions.length / 3;
        for (let i = 0; i < count; i += 3) {
            lines.push(`f ${vertex(i)} ${vertex(i + 1)} ${vertex(i + 2)}`);
        }
        offset += positions.length / 3;
    }
    return Buffer.from(lines.join("\n") + "\n");
}

async function pack(filename, input, options) {
    // Keep named meshes and floating-point positions so the viewer can use
    // each geometry directly, without an extra scale or offset on the axle.
    await gltfpack.pack(["-i", "gears.obj", "-o", filename, "-kn", "-cc", "-vpf", ...options], {
        read: () => input,
        write: (name, bytes) => {
            fs.writeFileSync(path.join(models, name), bytes);
            console.log(`${name}  ${bytes.length} bytes`);
        },
    });
}

async function build() {
    const importer = await occtImport();
    const corrected = {
        ball: readIges(importer, "csg_reconstructed.iges"),
        pinion: readIges(importer, "mpg_corrected.iges"),
    };
    // Simplify with normals and a relative error limit to retain tooth edges.
    await pack("corrected.glb", toObj(corrected, true), [
        "-vp", "15", "-vn", "10", "-sv", "-si", "0.2", "-se", "0.00065",
    ]);

    const original = { ball: readStl("csg.stl"), pinion: readStl("mpg.stl") };
    await pack("original.glb", toObj(original, false), ["-vp", "16"]);
}

build().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
