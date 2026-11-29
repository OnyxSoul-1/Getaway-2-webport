// Prototype handling and approximate static collision. Not the original game's
// physics: walls are inferred from visible map triangles, not collision meshes.
(function (root) {
  'use strict';
  const CELL = 16;
  const RADIUS = 0.85;

  function createWalls(vertices, indices) {
    const cells = new Map();
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i] * 3, b = indices[i + 1] * 3, c = indices[i + 2] * 3;
      const abx = vertices[b] - vertices[a], aby = vertices[b + 1] - vertices[a + 1], abz = vertices[b + 2] - vertices[a + 2];
      const acx = vertices[c] - vertices[a], acy = vertices[c + 1] - vertices[a + 1], acz = vertices[c + 2] - vertices[a + 2];
      const nx = aby * acz - abz * acy, ny = abz * acx - abx * acz, nz = abx * acy - aby * acx;
      const length = Math.hypot(nx, ny, nz);
      const minY = Math.min(vertices[a + 1], vertices[b + 1], vertices[c + 1]);
      const maxY = Math.max(vertices[a + 1], vertices[b + 1], vertices[c + 1]);
      if (length < 1e-6 || Math.abs(ny) / length > 0.35 || maxY - minY < 0.4) continue;
      const x0 = Math.floor(Math.min(vertices[a], vertices[b], vertices[c]) / CELL);
      const x1 = Math.floor(Math.max(vertices[a], vertices[b], vertices[c]) / CELL);
      const z0 = Math.floor(Math.min(vertices[a + 2], vertices[b + 2], vertices[c + 2]) / CELL);
      const z1 = Math.floor(Math.max(vertices[a + 2], vertices[b + 2], vertices[c + 2]) / CELL);
      if ((x1 - x0 + 1) * (z1 - z0 + 1) > 256) continue;
      for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
        const key = `${x},${z}`;
        if (!cells.has(key)) cells.set(key, []);
        cells.get(key).push(i);
      }
    }
    return {vertices, indices, cells};
  }

  function wallAt(walls, x, y, z, radius = RADIUS) {
    if (!walls) return false;
    const {vertices, indices, cells} = walls;
    const height = y + 0.65;
    const candidates = new Set();
    for (let cx = Math.floor((x - radius) / CELL); cx <= Math.floor((x + radius) / CELL); cx++) {
      for (let cz = Math.floor((z - radius) / CELL); cz <= Math.floor((z + radius) / CELL); cz++) {
        for (const index of cells.get(`${cx},${cz}`) || []) candidates.add(index);
      }
    }
    for (const i of candidates) {
      const points = [indices[i] * 3, indices[i + 1] * 3, indices[i + 2] * 3];
      const crossings = [];
      for (let k = 0; k < 3; k++) {
        const a = points[k], b = points[(k + 1) % 3];
        const ya = vertices[a + 1], yb = vertices[b + 1];
        if (Math.abs(yb - ya) < 1e-7 || height < Math.min(ya, yb) || height > Math.max(ya, yb)) continue;
        const t = (height - ya) / (yb - ya);
        crossings.push([vertices[a] + t * (vertices[b] - vertices[a]), vertices[a + 2] + t * (vertices[b + 2] - vertices[a + 2])]);
      }
      if (crossings.length < 2) continue;
      const [a, b] = crossings;
      const dx = b[0] - a[0], dz = b[1] - a[1], len = dx * dx + dz * dz;
      if (len < 1e-12) continue;
      const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / len));
      if ((x - a[0] - t * dx) ** 2 + (z - a[1] - t * dz) ** 2 < radius ** 2) return true;
    }
    return false;
  }

  function velocity(speed, throttle, dt) {
    if (throttle > 0) speed += (speed < 0 ? 45 : 28) * dt;
    else if (throttle < 0) speed -= (speed > 0 ? 48 : 20) * dt;
    speed *= Math.exp(-(throttle ? 0.45 : 1.1) * dt);
    return Math.max(-11, Math.min(36, speed));
  }

  function move(car, dt, walls) {
    const distance = car.speed * dt;
    const steps = Math.max(1, Math.ceil(Math.abs(distance) / 0.4));
    const dx = -Math.sin(car.angle) * distance / steps;
    const dz = -Math.cos(car.angle) * distance / steps;
    let hit = false;
    for (let i = 0; i < steps; i++) {
      if (!wallAt(walls, car.x + dx, car.y, car.z + dz)) { car.x += dx; car.z += dz; continue; }
      hit = true;
      if (!wallAt(walls, car.x + dx, car.y, car.z)) car.x += dx;
      else if (!wallAt(walls, car.x, car.y, car.z + dz)) car.z += dz;
      break;
    }
    if (hit) car.speed *= -0.15;
    return hit;
  }

  // The recovered model faces +Z, while the prototype's forward vector is -Z.
  function modelVertex(car, x, y, z) {
    const c = Math.cos(car.angle + Math.PI), s = Math.sin(car.angle + Math.PI);
    return [car.x + x * c + z * s, car.y + y, car.z - x * s + z * c];
  }

  const api = {createWalls, wallAt, velocity, move, modelVertex};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.DrivingPhysics = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
