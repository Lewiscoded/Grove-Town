// =============================================================
// Collision.js — simple 2D (top-down) collision.
// The ground is flat, so everything is checked on the x/z plane:
//   boxes   = walls, furniture, buildings (axis-aligned)
//   circles = trees
// Used for: pushing players/entity out of walls, and line-of-sight.
// =============================================================

import { clamp } from '../utils/math.js';

export class CollisionWorld {
  constructor(boundsRadius = Infinity) {
    this.boxes = [];
    this.circles = [];
    this.boundsRadius = boundsRadius; // round invisible wall around the map
  }

  // Returns the box, so it can be switched off later (box.off = true), e.g. an open door.
  addBox(minX, minZ, maxX, maxZ, { blocksSight = true } = {}) {
    const b = { minX, minZ, maxX, maxZ, blocksSight, off: false };
    this.boxes.push(b);
    return b;
  }

  // Convenience: box from centre + size.
  addBoxCentered(x, z, w, d, opts) {
    return this.addBox(x - w / 2, z - d / 2, x + w / 2, z + d / 2, opts);
  }

  addCircle(x, z, r, { blocksSight = true } = {}) {
    this.circles.push({ x, z, r, blocksSight });
  }

  // Push `pos` ({x, z}) out of anything it overlaps.
  resolve(pos, radius) {
    for (let iter = 0; iter < 3; iter++) {
      for (const b of this.boxes) {
        if (b.off) continue;
        const cx = clamp(pos.x, b.minX, b.maxX);
        const cz = clamp(pos.z, b.minZ, b.maxZ);
        const dx = pos.x - cx;
        const dz = pos.z - cz;
        const d2 = dx * dx + dz * dz;
        if (d2 >= radius * radius) continue;

        if (d2 > 1e-8) {
          const d = Math.sqrt(d2);
          const push = (radius - d) / d;
          pos.x += dx * push;
          pos.z += dz * push;
        } else {
          // Centre is inside the box: push out along the shortest side.
          const left = pos.x - b.minX, right = b.maxX - pos.x;
          const top = pos.z - b.minZ, bottom = b.maxZ - pos.z;
          const m = Math.min(left, right, top, bottom);
          if (m === left) pos.x = b.minX - radius;
          else if (m === right) pos.x = b.maxX + radius;
          else if (m === top) pos.z = b.minZ - radius;
          else pos.z = b.maxZ + radius;
        }
      }

      for (const c of this.circles) {
        const dx = pos.x - c.x;
        const dz = pos.z - c.z;
        const min = radius + c.r;
        const d2 = dx * dx + dz * dz;
        if (d2 < min * min && d2 > 1e-8) {
          const d = Math.sqrt(d2);
          pos.x += (dx / d) * (min - d);
          pos.z += (dz / d) * (min - d);
        }
      }
    }

    const len = Math.hypot(pos.x, pos.z);
    const max = this.boundsRadius - radius;
    if (len > max) {
      pos.x *= max / len;
      pos.z *= max / len;
    }
  }

  isInsideBox(x, z, pad = 0) {
    return this.boxes.some((b) => !b.off && x > b.minX - pad && x < b.maxX + pad && z > b.minZ - pad && z < b.maxZ + pad);
  }

  // Is the straight line from A to B blocked?
  //   pad            -> treat walls as thicker (keeps paths away from edges)
  //   includeCircles -> trees block it too (used for eyesight)
  segmentBlocked(ax, az, bx, bz, { pad = 0, includeCircles = false } = {}) {
    for (const b of this.boxes) {
      if (!b.blocksSight || b.off) continue;
      if (segmentHitsBox(ax, az, bx, bz, b.minX - pad, b.minZ - pad, b.maxX + pad, b.maxZ + pad)) return true;
    }
    if (includeCircles) {
      const minX = Math.min(ax, bx), maxX = Math.max(ax, bx);
      const minZ = Math.min(az, bz), maxZ = Math.max(az, bz);
      for (const c of this.circles) {
        if (!c.blocksSight) continue;
        if (c.x < minX - c.r || c.x > maxX + c.r || c.z < minZ - c.r || c.z > maxZ + c.r) continue;
        if (segmentHitsCircle(ax, az, bx, bz, c.x, c.z, c.r)) return true;
      }
    }
    return false;
  }
}

// Slab test: does segment A->B cross the rectangle?
function segmentHitsBox(ax, az, bx, bz, minX, minZ, maxX, maxZ) {
  let t0 = 0, t1 = 1;
  const axes = [
    [ax, bx - ax, minX, maxX],
    [az, bz - az, minZ, maxZ],
  ];
  for (const [p, d, min, max] of axes) {
    if (Math.abs(d) < 1e-9) {
      if (p < min || p > max) return false;
    } else {
      let ta = (min - p) / d;
      let tb = (max - p) / d;
      if (ta > tb) [ta, tb] = [tb, ta];
      t0 = Math.max(t0, ta);
      t1 = Math.min(t1, tb);
      if (t0 > t1) return false;
    }
  }
  return true;
}

function segmentHitsCircle(ax, az, bx, bz, cx, cz, r) {
  const dx = bx - ax, dz = bz - az;
  const len2 = dx * dx + dz * dz || 1e-9;
  const t = clamp(((cx - ax) * dx + (cz - az) * dz) / len2, 0, 1);
  const px = ax + dx * t, pz = az + dz * t;
  return (px - cx) ** 2 + (pz - cz) ** 2 < r * r;
}
