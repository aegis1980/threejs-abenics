// Pitch radii in millimetres, matching both IGES solids.
const ballRadius = 48;
const pinionRadius = 24;
export const centreDistance = ballRadius + pinionRadius;
const gearRatio = ballRadius / pinionRadius;

// ABENICS, Table V, perpendicular layout. Each fixed module's +X points
// from the ball centre to the pinion. The two tooth patterns follow X and Y.
export const modules = [
    { mount: [Math.PI / 2, 0, -Math.PI / 4], axis: [1, 0, 0] },
    { mount: [-Math.PI / 2, 0, 3 * Math.PI / 4], axis: [0, 1, 0] },
];

// J is the ball's structural axis expressed in the fixed module (eq. 13).
// The pinion axle is local Z. Roll about X until J lies in the gear's XY plane,
// then counter-rotate about that axle at the external gear ratio (eqs. 14–16).
export function driveAngles({ x, y, z }, previousRoll = 0) {
    const transverse = Math.hypot(y, z);
    if (transverse < 1e-10) {
        // At either pole the axle direction is free and pitch is a whole turn.
        return { roll: previousRoll, pitch: 0 };
    }

    // Both axle directions describe the same plane. Use the nearer one and
    // reverse the signed pitch with it to roll smoothly through a pole.
    const along = y * Math.cos(previousRoll) + z * Math.sin(previousRoll);
    const sign = along < 0 ? -1 : 1;
    const roll = Math.atan2(sign * z, sign * y);
    const pitch = -gearRatio * Math.atan2(sign * transverse, x);
    return { roll, pitch };
}
