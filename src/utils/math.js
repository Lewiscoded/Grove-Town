// Small math helpers used across the game.

export const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
export const lerp = (a, b, t) => a + (b - a) * t;

// Distance on the ground plane (x/z only).
export function dist2D(ax, az, bx, bz) {
  return Math.hypot(bx - ax, bz - az);
}

// Smoothly turn angle `a` toward `b` (handles wrap-around at ±PI).
export function lerpAngle(a, b, t) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

// Frame-rate independent smoothing factor.
export const smooth = (rate, dt) => 1 - Math.exp(-rate * dt);

// Yaw that faces along a direction. Matches the camera convention:
// yaw 0 looks toward -Z, forward = (-sin(yaw), -cos(yaw)).
export const yawFromDir = (dx, dz) => Math.atan2(-dx, -dz);

// 3D forward vector from yaw + pitch (same convention as the camera).
export function forwardFromAngles(yaw, pitch) {
  const c = Math.cos(pitch);
  return { x: -Math.sin(yaw) * c, y: Math.sin(pitch), z: -Math.cos(yaw) * c };
}

export const round2 = (v) => Math.round(v * 100) / 100;
