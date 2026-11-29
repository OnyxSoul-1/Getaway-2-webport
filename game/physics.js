// Prototype handling and approximate static collision. Not the original game's
// physics: walls are inferred from visible map triangles, not collision meshes.
(function (root) {
  'use strict';
  const CELL = 16;
  const RADIUS = 0.85;
  // Profiles tune the single recovered car, not separate unlocked car models.
  const profiles = Object.freeze({
    slow: Object.freeze({maxKmh:65, acceleration:12, grip:4.3, turn:1.05}),
    medium: Object.freeze({maxKmh:95, acceleration:19, grip:3.2, turn:1.25}),
    fast: Object.freeze({maxKmh:125, acceleration:25, grip:2.4, turn:1.45})
  });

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
      // Low vertical pieces act like lightweight props; the recovered mesh has
      // no object mass or breakability metadata, so this is only an estimate.
      if (length < 1e-6 || Math.abs(ny) / length > 0.35 || maxY - minY < 1.0) continue;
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

  // A powered car with a separate travel velocity. This retains some lateral
  // momentum in turns while grip pulls it back toward the nose of the car.
  function drive(car, steer, dt, profile = profiles.medium, backing = false) {
    const speed = Math.hypot(car.vx, car.vz);
    car.angle += steer * profile.turn * (0.6 + 0.4 * Math.min(speed / 12, 1)) * (backing ? -1 : 1) * dt;
    const fx = -Math.sin(car.angle), fz = -Math.cos(car.angle);
    const forward = car.vx * fx + car.vz * fz;
    const lateralX = car.vx - forward * fx, lateralZ = car.vz - forward * fz;
    const nextForward = backing ? Math.max(-6, forward - 20 * dt) : Math.min(profile.maxKmh / 3.6, Math.max(0, forward + profile.acceleration * dt));
    const grip = Math.exp(-profile.grip * dt);
    car.vx = fx * nextForward + lateralX * grip;
    car.vz = fz * nextForward + lateralZ * grip;
    const limit = backing ? 6 : profile.maxKmh / 3.6;
    const actual = Math.hypot(car.vx, car.vz);
    if (actual > limit) { car.vx *= limit / actual; car.vz *= limit / actual; }
    car.speed = Math.hypot(car.vx, car.vz);
    const desiredRoll = -steer * Math.min(speed / 15, 1) * 0.09;
    car.roll = (car.roll || 0) + (desiredRoll - (car.roll || 0)) * (1 - Math.exp(-7 * dt));
  }

  // Substeps prevent tunneling. Obstacles remain solid; a glancing hit keeps
  // tangential momentum instead of bouncing to a complete stop.
  function move(car, dt, walls) {
    const steps = Math.max(1, Math.ceil(Math.hypot(car.vx, car.vz) * dt / 0.35));
    let impact = 0;
    for (let i = 0; i < steps; i++) {
      const dx = car.vx * dt / steps, dz = car.vz * dt / steps;
      if (!wallAt(walls, car.x + dx, car.y, car.z + dz)) { car.x += dx; car.z += dz; continue; }
      const canX = !wallAt(walls, car.x + dx, car.y, car.z);
      const canZ = !wallAt(walls, car.x, car.y, car.z + dz);
      if (canX && Math.abs(dx) > 1e-8) { car.x += dx; impact = Math.max(impact, Math.abs(car.vz)); car.vz = 0; }
      else if (canZ && Math.abs(dz) > 1e-8) { car.z += dz; impact = Math.max(impact, Math.abs(car.vx)); car.vx = 0; }
      else { impact = Math.max(impact, Math.hypot(car.vx, car.vz)); car.vx = 0; car.vz = 0; break; }
    }
    car.speed = Math.hypot(car.vx, car.vz);
    return impact;
  }

  // Automatic driving needs an escape from a dead-on wall even though there
  // is no reverse control: back off briefly, then resume forward acceleration.
  function step(car, steer, dt, profile, walls) {
    const backing = (car.backing || 0) > 0;
    drive(car, steer, dt, profile, backing);
    const impact = move(car, dt, walls);
    if (backing) { car.backing = Math.max(0, car.backing - dt); car.blocked = 0; }
    else if (impact > 0 && car.speed < 1.5) {
      car.blocked = (car.blocked || 0) + dt;
      if (car.blocked > 0.7) { car.backing = 0.9; car.blocked = 0; }
    } else car.blocked = 0;
    return impact;
  }

  // The recovered model faces +Z, while the prototype's forward vector is -Z.
  function modelVertex(car, x, y, z) {
    const roll = car.roll || 0, pivot = 0.35;
    const tiltedX = x * Math.cos(roll) - (y - pivot) * Math.sin(roll);
    const tiltedY = pivot + x * Math.sin(roll) + (y - pivot) * Math.cos(roll);
    const c = Math.cos(car.angle + Math.PI), s = Math.sin(car.angle + Math.PI);
    return [car.x + tiltedX * c + z * s, car.y + tiltedY, car.z - tiltedX * s + z * c];
  }

  const api = {profiles, createWalls, wallAt, drive, move, step, modelVertex};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.DrivingPhysics = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
