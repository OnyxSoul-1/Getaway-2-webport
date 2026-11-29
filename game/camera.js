// Elevated chase camera. Heading uses the same convention as the vehicle:
// zero faces -Z. Positions are in map units, angles in radians.
(function (root) {
  'use strict';
  function reset(car) {
    return {x:car.x, y:car.y, z:car.z, yaw:car.angle || 0, zoom:1, shake:0, time:0};
  }
  function update(camera, car, dt, impact = 0) {
    const heading = car.angle || 0;
    // Shortest angular arc prevents a full spin when heading wraps at ±π.
    const difference = Math.atan2(Math.sin(heading-camera.yaw),Math.cos(heading-camera.yaw));
    camera.yaw += difference * (1 - Math.exp(-2.2 * dt));
    camera.yaw = Math.atan2(Math.sin(camera.yaw),Math.cos(camera.yaw));
    const speed = Math.hypot(car.vx, car.vz);
    const ahead = 1.5 * Math.min(speed / 15, 1);
    // Blend travel direction with facing direction to anticipate drifts.
    const fx=-Math.sin(car.angle||0), fz=-Math.cos(car.angle||0);
    const tx = car.x + (speed > 0.01 ? (car.vx / speed*.7+fx*.3) * ahead : 0);
    const tz = car.z + (speed > 0.01 ? (car.vz / speed*.7+fz*.3) * ahead : 0);
    const follow = 1 - Math.exp(-2 * dt);
    camera.x += (tx - camera.x) * follow;
    camera.y += (car.y - camera.y) * follow;
    camera.z += (tz - camera.z) * follow;
    // Keep the player in frame without eliminating the trailing response.
    const lag=Math.hypot(car.x-camera.x,car.z-camera.z);
    if(lag>7){camera.x=car.x+(camera.x-car.x)*7/lag;camera.z=car.z+(camera.z-car.z)*7/lag;}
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
  function pose(camera) {
    const shake=offset(camera);
    // Frame the car below center, leaving more of the road visible ahead as
    // in the reference footage. This affects composition, not follow lag.
    const framing=4.5*camera.zoom;
    const target=[camera.x-Math.sin(camera.yaw)*framing+shake[0],camera.y+shake[1],camera.z-Math.cos(camera.yaw)*framing+shake[2]];
    // A fixed ~40° pitch while yaw follows the car; shake translates both
    // eye and target so impact does not accidentally rotate the camera.
    const distance=25.65*camera.zoom;
    return {target,eye:[target[0]+Math.sin(camera.yaw)*distance,
      target[1]+21.5*camera.zoom,target[2]+Math.cos(camera.yaw)*distance]};
  }
  const api = {reset, update, offset, pose};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ChaseCamera = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
