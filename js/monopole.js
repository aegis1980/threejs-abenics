import { centreDistance } from "./kinematics.js";

// One half-tooth sampled from the ball's equatorial section.
// [degrees from tooth centre, radius in mm]. Revolving this profile around
// one structural axis gives the cutter in Fig. 5 of the ABENICS paper.
const profile = [
    [0, 51], [1.26, 51], [1.67, 50.28], [2.32, 49.06], [2.775, 48.09],
    [3.23, 46.95], [3.59, 45.72], [3.65, 45.12], [3.67, 44.35], [5.625, 44.35],
];
const radians = Math.PI / 180;
const toothPitch = 360 / 32;
const clearance = 0.2;
const blankRadius = 27;
const halfWidth = 12.5;
const boreRadius = 4.25;

function cutterRadius(angle) {
    const degrees = angle / radians;
    const nearest = Math.round(degrees / toothPitch) * toothPitch;
    // Widen the cutting edge slightly to allow for the sampled flanks.
    const offset = Math.max(0, Math.abs(degrees - nearest) - 0.08);
    let i = 1;
    while (profile[i][0] < offset) i++;
    const [a, inner] = profile[i - 1];
    const [b, outer] = profile[i];
    return inner + (outer - inner) * (offset - a) / (b - a) + clearance;
}

// Sample the swept cutter on a ray at angle alpha from the pinion's -X.
// For ball rotation phi, the pinion turns -2 phi, so delta = alpha - 2 phi.
// Only the +/-32 degrees facing the ball can reach its 51 mm tooth tips.
function cutColumn(alpha, layers) {
    const radii = new Float32Array(layers + 1).fill(blankRadius);
    const d = centreDistance;
    for (let degrees = -32; degrees <= 32; degrees += 0.25) {
        const delta = degrees * radians;
        const phi = (alpha - delta) / 2;
        const cosDelta = Math.cos(delta);
        const centreProjection = d * Math.cos(phi);
        const rayProjection = Math.cos(delta - phi);
        for (let j = 0; j <= layers; j++) {
            const z = halfWidth * j / layers;
            let r = radii[j];
            while (r > d - profile[0][1] - clearance) {
                const distance = Math.sqrt(d * d + r * r - 2 * d * r * cosDelta + z * z);
                if (distance > profile[0][1] + clearance) break;
                const axial = centreProjection - r * rayProjection;
                const angle = Math.acos(Math.min(1, Math.abs(axial) / distance));
                if (distance >= cutterRadius(angle)) break;
                r -= 0.025;
            }
            radii[j] = r;
        }
    }
    return radii;
}

// Mirror the cut over Y and Z. Each column runs from the bottom bore edge
// over the teeth to the top bore edge, then wraps down the inside of the bore.
export function generateMonopole() {
    const columns = 720;
    const layers = 40;
    const rows = 2 * layers + 3;
    const positions = [];
    const indices = [];
    const cuts = [];
    for (let i = 0; i < columns; i++) {
        const alpha = 2 * Math.PI * i / columns;
        const x = -Math.cos(alpha);
        const y = -Math.sin(alpha);
        if (i <= columns / 2) cuts.push(cutColumn(alpha, layers));
        const radii = cuts[Math.min(i, columns - i)];

        positions.push(boreRadius * x, boreRadius * y, -halfWidth);
        for (let j = -layers; j <= layers; j++) {
            const r = radii[Math.abs(j)];
            positions.push(r * x, r * y, halfWidth * j / layers);
        }
        positions.push(boreRadius * x, boreRadius * y, halfWidth);

        const current = i * rows;
        const next = ((i + 1) % columns) * rows;
        for (let j = 0; j < rows; j++) {
            const k = (j + 1) % rows;
            indices.push(current + j, next + j, current + k, next + j, next + k, current + k);
        }
    }
    return { positions, indices };
}
