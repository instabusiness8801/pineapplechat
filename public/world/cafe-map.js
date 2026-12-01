(function () {
  'use strict';

  const width = 800;
  const height = 450;
  // Feet anchors leave room for both shoes at furniture edges. Sprites can extend above them.
  const floor = [[27, 262], [115, 242], [250, 221], [291, 165],
    [335, 143], [547, 135], [553, 157], [744, 208], [675, 237],
    [670, 289], [617, 329], [604, 375], [653, 437], [233, 437],
    [237, 353], [173, 313], [108, 299], [93, 275]];

  function walkable(x, y) {
    let inside = false;
    for (let i = 0, j = floor.length - 1; i < floor.length; j = i++) {
      const [ax, ay] = floor[j];
      const [bx, by] = floor[i];
      const cross = (bx - ax) * (y - ay) - (by - ay) * (x - ax);
      if (Math.abs(cross) < 1e-6 && x >= Math.min(ax, bx) - 1e-7 &&
          x <= Math.max(ax, bx) + 1e-7 && y >= Math.min(ay, by) - 1e-7 &&
          y <= Math.max(ay, by) + 1e-7) return true;
      if ((ay > y) !== (by > y) && x < ax + (bx - ax) * (y - ay) / (by - ay)) inside = !inside;
    }
    return inside;
  }

  function clamp(x, y) {
    if (walkable(x, y)) return [x, y];
    let nearest;
    let best = Infinity;
    floor.forEach(([ax, ay], i) => {
      const [bx, by] = floor[(i + 1) % floor.length];
      const dx = bx - ax;
      const dy = by - ay;
      const fraction = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
      const point = [ax + dx * fraction, ay + dy * fraction];
      const distance = Math.hypot(x - point[0], y - point[1]);
      if (distance < best) { best = distance; nearest = point; }
    });
    return nearest;
  }

  function clearPath(x, y, toX, toY) {
    const steps = Math.max(1, Math.ceil(Math.hypot(toX - x, toY - y) / 2));
    for (let i = 1; i <= steps; i++) {
      if (!walkable(x + (toX - x) * i / steps, y + (toY - y) * i / steps)) return false;
    }
    return true;
  }

  function findRoute(from, x, y) {
    const end = clamp(x, y);
    if (clearPath(from.x, from.y, ...end)) return [end];
    const nodes = [[from.x, from.y], end, ...floor];
    const costs = nodes.map(() => Infinity);
    const parents = [];
    const visited = new Set();
    costs[0] = 0;
    while (true) {
      const current = costs.reduce((best, cost, i) =>
        !visited.has(i) && cost < (costs[best] ?? Infinity) ? i : best, -1);
      if (current < 0) return [];
      if (current === 1) break;
      visited.add(current);
      const [ax, ay] = nodes[current];
      nodes.forEach(([bx, by], i) => {
        const cost = costs[current] + Math.hypot(bx - ax, by - ay);
        if (cost >= costs[i] || !clearPath(ax, ay, bx, by)) return;
        costs[i] = cost;
        parents[i] = current;
      });
    }
    const route = [];
    for (let i = 1; i !== 0; i = parents[i]) route.unshift(nodes[i]);
    return route;
  }

  const layout = { width, height, walkable, clamp, clearPath, findRoute };
  if (typeof module !== 'undefined' && module.exports) module.exports = layout;
  else window.CafeLayout = layout;
}());
