// Fixed-orientation perspective chase camera. Positions are in map units.
(function (root) {
  'use strict';
  function reset(car) {
    return {x:car.x, y:car.y, z:car.z, zoom:1, shake:0, time:0};
  }
  function update(camera, car, dt, impact = 0) {
    const speed = Math.hypot(car.vx, car.vz);
    const ahead = 6 * Math.min(speed / 15, 1);
    // Blend travel direction with facing direction to anticipate drifts.
    const fx=-Math.sin(car.angle||0), fz=-Math.cos(car.angle||0);
    const tx = car.x + (speed > 0.01 ? (car.vx / speed*.7+fx*.3) * ahead : 0);
    const tz = car.z + (speed > 0.01 ? (car.vz / speed*.7+fz*.3) * ahead : 0);
    const follow = 1 - Math.exp(-4 * dt);
    camera.x += (tx - camera.x) * follow;
    camera.y += (car.y - camera.y) * follow;
    camera.z += (tz - camera.z) * follow;
    const zoom = 1 + 0.13 * Math.max(Math.min(speed / 34, 1), Math.min((car.airborne || 0) / 3, 1));
    camera.zoom += (zoom - camera.zoom) * (1 - Math.exp(-2.5 * dt));
    if (impact > 10 && camera.shake < 0.05) camera.shake = Math.min(0.6, impact / 45);
    camera.time += dt;
    camera.shake *= Math.exp(-8 * dt);
    return camera;
  }
  function offset(camera) {
    return [Math.sin(camera.time * 39) * camera.shake, Math.sin(camera.time * 51) * camera.shake * 0.65, Math.cos(camera.time * 43) * camera.shake];
  }
  const api = {reset, update, offset};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ChaseCamera = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
