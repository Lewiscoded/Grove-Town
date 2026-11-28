// =============================================================
// NavGraph.js — how the entity finds its way around walls.
// The map provides a list of waypoints. Any two waypoints that
// can "see" each other (no wall between them) get linked.
// findPath() then runs A* over those links.
// =============================================================

import { dist2D } from '../utils/math.js';

export class NavGraph {
  constructor(points, collision, { maxLink = 26, pad = 0.4 } = {}) {
    this.collision = collision;
    this.pad = pad;
    this.nodes = points.map(([x, z], i) => ({ i, x, z, links: [] }));

    for (let a = 0; a < this.nodes.length; a++) {
      for (let b = a + 1; b < this.nodes.length; b++) {
        const A = this.nodes[a], B = this.nodes[b];
        const d = dist2D(A.x, A.z, B.x, B.z);
        if (d > maxLink) continue;
        if (collision.segmentBlocked(A.x, A.z, B.x, B.z, { pad })) continue;
        A.links.push({ node: B, cost: d });
        B.links.push({ node: A, cost: d });
      }
    }
  }

  nearestNode(x, z) {
    let best = null, bestD = Infinity;
    for (const n of this.nodes) {
      const d = dist2D(x, z, n.x, n.z);
      if (d < bestD) { bestD = d; best = n; }
    }
    return best;
  }

  // Closest node with a clear line from (x, z).
  nearestVisible(x, z) {
    const sorted = [...this.nodes].sort((a, b) => dist2D(x, z, a.x, a.z) - dist2D(x, z, b.x, b.z));
    for (let i = 0; i < Math.min(sorted.length, 12); i++) {
      const n = sorted[i];
      if (!this.collision.segmentBlocked(x, z, n.x, n.z, { pad: 0.2 })) return n;
    }
    return sorted[0];
  }

  randomNode(rng = Math.random) {
    return this.nodes[Math.floor(rng() * this.nodes.length)];
  }

  // Returns a list of {x, z} points ending at `to`.
  findPath(from, to) {
    const start = this.nearestVisible(from.x, from.z);
    const goal = this.nearestVisible(to.x, to.z);
    if (!start || !goal) return [{ x: to.x, z: to.z }];

    const open = new Set([start]);
    const came = new Map();
    const g = new Map([[start, 0]]);
    const f = new Map([[start, dist2D(start.x, start.z, goal.x, goal.z)]]);

    while (open.size) {
      let current = null, bestF = Infinity;
      for (const n of open) {
        const v = f.get(n) ?? Infinity;
        if (v < bestF) { bestF = v; current = n; }
      }
      if (current === goal) break;
      open.delete(current);

      for (const { node, cost } of current.links) {
        const tentative = g.get(current) + cost;
        if (tentative < (g.get(node) ?? Infinity)) {
          came.set(node, current);
          g.set(node, tentative);
          f.set(node, tentative + dist2D(node.x, node.z, goal.x, goal.z));
          open.add(node);
        }
      }
    }

    const path = [{ x: to.x, z: to.z }];
    let n = goal;
    if (n !== start && !came.has(n)) return path; // no route found
    while (n) {
      path.unshift({ x: n.x, z: n.z });
      n = came.get(n);
    }
    return path;
  }
}
