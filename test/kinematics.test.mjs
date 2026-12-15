import assert from "node:assert/strict";
import test from "node:test";
import { centreDistance, driveAngles } from "../js/kinematics.js";
import { generateMonopole } from "../js/monopole.js";

function close(actual, expected) {
    assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} should equal ${expected}`);
}

test("the pinion counter-rotates twice as far as the ball", () => {
    const angle = Math.PI / 6;
    const { roll, pitch } = driveAngles({ x: Math.cos(angle), y: Math.sin(angle), z: 0 });
    close(roll, 0);
    close(pitch, -2 * angle);
});

test("the two drive angles reconstruct the structural axis in every quadrant", () => {
    for (const x of [-0.9, -0.5, 0, 0.5, 0.9]) {
        const radius = Math.sqrt(1 - x * x);
        for (let i = 0; i < 24; i++) {
            const y = radius * Math.cos(i * Math.PI / 12);
            const z = radius * Math.sin(i * Math.PI / 12);
            const { roll, pitch } = driveAngles({ x, y, z });
            const phi = -pitch / 2;
            close(Math.cos(phi), x);
            close(Math.sin(phi) * Math.cos(roll), y);
            close(Math.sin(phi) * Math.sin(roll), z);
        }
    }
});

test("the axle keeps its direction through both poles", () => {
    const direction = 0.7;
    for (const pole of [0, Math.PI]) {
        let previous = direction;
        for (const step of [-0.01, 0, 0.01]) {
            const phi = pole + step;
            const { roll, pitch } = driveAngles({
                x: Math.cos(phi),
                y: Math.sin(phi) * Math.cos(direction),
                z: Math.sin(phi) * Math.sin(direction),
            }, previous);
            close(roll, direction);
            close(Math.sin(pitch), -Math.sin(2 * step));
            close(Math.cos(pitch), Math.cos(2 * step));
            previous = roll;
        }
    }
});

test("the pinion has a gap at the pole and 16 teeth around its midplane", () => {
    const { positions } = generateMonopole();
    const radii = [];
    for (let i = 0; i < positions.length; i += 3) {
        if (positions[i + 2] === 0) radii.push(Math.hypot(positions[i], positions[i + 1]));
    }
    const clearance = centreDistance - 51 - radii[0];
    assert.ok(clearance > 0 && clearance < 0.3);
    const tips = radii.filter((r, i) => r > 24 && radii[(i + 1) % radii.length] <= 24);
    assert.equal(tips.length, 16);
});
