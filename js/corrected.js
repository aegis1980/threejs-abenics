import * as THREE from "https://unpkg.com/three@0.122.0/build/three.module.js";
import { OrbitControls } from "https://unpkg.com/three@0.122.0/examples/jsm/controls/OrbitControls.js";
import { GUI } from "./dat.gui.module.js";
import { centreDistance, driveAngles, modules } from "./kinematics.js";

const radians = Math.PI / 180;
const settings = {
    roll: 0, pitch: 0, yaw: 0,
    axes: false,
    play: false,
};

async function loadGears() {
    const worker = new Worker(new URL("./iges-worker.js", import.meta.url));
    try {
        return await new Promise((resolve, reject) => {
            worker.onerror = event => reject(new Error(event.message));
            worker.onmessage = ({ data }) => {
                if (data.status) document.getElementById("status").textContent = data.status;
                else if (data.error) reject(new Error(data.error));
                else resolve(data);
            };
        });
    } finally {
        worker.terminate();
    }
}

function geometryFromMesh({ positions, normals, indices }) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    return geometry;
}

function createGear(geometry, colour) {
    const material = new THREE.MeshStandardMaterial({
        color: new THREE.Color(colour).convertSRGBToLinear(),
    });
    const gear = new THREE.Mesh(geometry, material);
    gear.castShadow = gear.receiveShadow = true;
    return gear;
}

function createDrive({ mount, axis }, geometry, colour) {
    const frame = new THREE.Group();
    frame.rotation.set(...mount, "XYZ");
    frame.position.set(centreDistance, 0, 0).applyQuaternion(frame.quaternion);

    const toLocal = frame.quaternion.clone().inverse();
    const structuralAxis = new THREE.Vector3(...axis);
    const localAxis = new THREE.Vector3();
    const gear = createGear(geometry, colour);
    const axes = new THREE.AxesHelper(37);
    gear.add(axes);
    frame.add(gear);

    function update(ball, reset) {
        localAxis.copy(structuralAxis).applyQuaternion(ball.quaternion).applyQuaternion(toLocal);
        const { roll, pitch } = driveAngles(localAxis, reset ? 0 : gear.rotation.x);
        gear.rotation.set(roll, 0, pitch, "XYZ");
        axes.visible = settings.axes;
    }
    return { frame, update };
}

async function init() {
    const meshes = await loadGears();
    const ballGeometry = geometryFromMesh(meshes.ball);
    const pinionGeometry = geometryFromMesh(meshes.pinion);

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    document.body.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xe7eef6);
    const camera = new THREE.PerspectiveCamera(43, 1, 1, 2000);
    camera.up.set(0, 0, 1);
    camera.position.set(-77, -232, 65);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 0, -12);
    controls.update();
    controls.saveState();

    const key = new THREE.DirectionalLight(0xffffff, 1.05);
    key.position.set(120, -180, 240);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    Object.assign(key.shadow.camera, { left: -110, right: 110, top: 110, bottom: -110, near: 200, far: 450 });
    key.shadow.camera.updateProjectionMatrix();
    key.shadow.normalBias = 0.12;
    const rim = new THREE.DirectionalLight(0xffffff, 0.75);
    rim.position.set(-4, 3, 2);
    scene.add(key, rim, new THREE.HemisphereLight(0xffffff, 0xc8d7ea, 0.45));

    const ball = createGear(ballGeometry, 0x36749c);
    const ballAxes = new THREE.AxesHelper(69);
    ball.add(ballAxes);
    const driveA = createDrive(modules[0], pinionGeometry, 0xe89932);
    const driveB = createDrive(modules[1], pinionGeometry, 0xd65232);
    scene.add(ball, driveA.frame, driveB.frame);

    function render() {
        renderer.render(scene, camera);
    }

    function updatePose(reset = false) {
        ball.rotation.set(settings.roll * radians, settings.pitch * radians, settings.yaw * radians, "XYZ");
        ballAxes.visible = settings.axes;
        driveA.update(ball, reset);
        driveB.update(ball, reset);
        render();
    }

    controls.addEventListener("change", render);
    function resize() {
        camera.aspect = window.innerWidth / window.innerHeight;
        // Keep the whole assembly visible in portrait as well as landscape.
        camera.fov = 2 * Math.atan(Math.tan(43 * radians / 2) / Math.min(1, camera.aspect)) / radians;
        camera.updateProjectionMatrix();
        renderer.setSize(window.innerWidth, window.innerHeight);
        render();
    }
    window.addEventListener("resize", resize);

    const gui = new GUI();
    for (const angle of ["roll", "pitch", "yaw"]) {
        const label = angle[0].toUpperCase() + angle.slice(1) + " (°)";
        gui.add(settings, angle, -180, 180, 0.1).name(label).onChange(() => {
            settings.play = false;
            playControl.updateDisplay();
            updatePose();
        });
    }
    gui.add(settings, "axes").name("Show axes").onChange(() => updatePose());
    const playControl = gui.add(settings, "play").name("Play demo").onChange(play);
    let time = 0;
    let lastFrame;
    let frameId;
    function play(enabled) {
        cancelAnimationFrame(frameId);
        lastFrame = performance.now();
        if (enabled) frameId = requestAnimationFrame(animate);
    }

    function animate(now) {
        if (!settings.play) return;
        time += Math.min(now - lastFrame, 100) / 1000;
        lastFrame = now;
        settings.roll = 35 * Math.sin(time);
        settings.pitch = 28 * Math.sin(time * 0.7);
        settings.yaw = 55 * Math.sin(time * 0.5);
        gui.updateDisplay();
        updatePose();
        frameId = requestAnimationFrame(animate);
    }

    settings.reset = () => {
        time = 0;
        settings.play = false;
        settings.roll = settings.pitch = settings.yaw = 0;
        controls.reset();
        gui.updateDisplay();
        updatePose(true);
    };
    gui.add(settings, "reset").name("Reset view & pose");
    updatePose();
    resize();
    document.getElementById("status").remove();
}

init().catch(error => {
    console.error(error);
    document.getElementById("status").textContent =
        "Unable to start the simulation. " + error.message;
});
