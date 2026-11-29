// Prototype handling and approximate static collision. Not the original game's
// physics: walls are inferred from visible map triangles, not collision meshes.
(function (root) {
  'use strict';
  const CELL = 16;
  const RADIUS = 0.85;
  // Approximate arcade handling. Engine force and drag produce a natural
  // cruising pace without a hard velocity cap. These are not original stats.
  const profiles = Object.freeze({
    slow: Object.freeze({engine:14, drag:.53, grip:4.0, turn:1.0, mass:2.0}),
    medium: Object.freeze({engine:21, drag:.70, grip:3.0, turn:1.3, mass:1.25}),
    fast: Object.freeze({engine:27, drag:.72, grip:2.25, turn:1.48, mass:0.9})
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
      // Exclude almost-flat faces and very thin vertical edges. Low curbs
      // are ignored later by clipping to the car’s height above ground.
      // Without scene object metadata this cannot identify every small prop.
      if (length < 1e-6 || Math.abs(ny) / length > 0.3 || maxY - minY < 0.06) continue;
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

  function wallAt(walls, x, y, z, radius = RADIUS, height = 1.35) {
    if (!walls) return false;
    if (walls.grid) {
      for (const tile of walls.gridApi.candidates(walls.grid,x,z,radius))
        if (wallAt(walls.base,x-tile.ox,y,z-tile.oz,radius,height)) return true;
      return false;
    }
    const {vertices, indices, cells} = walls;
    const candidates = new Set();
    for (let cx = Math.floor((x - radius) / CELL); cx <= Math.floor((x + radius) / CELL); cx++) {
      for (let cz = Math.floor((z - radius) / CELL); cz <= Math.floor((z + radius) / CELL); cz++) {
        for (const index of cells.get(`${cx},${cz}`) || []) candidates.add(index);
      }
    }
    for (const i of candidates) {
      const points = [indices[i] * 3, indices[i + 1] * 3, indices[i + 2] * 3];
      // Clip each triangle to the car's height range then test its projected
      // polygon. This catches fence rails between the old single-height slice.
      let poly = points.map(p=>[vertices[p],vertices[p+1],vertices[p+2]]);
      for (const [clipHeight,keepAbove] of [[y+0.2,true],[y+height,false]]) {
        const out=[];
        for(let j=0;j<poly.length;j++){
          const a=poly[j], b=poly[(j+1)%poly.length];
          const insideA=keepAbove ? a[1]>=clipHeight : a[1]<=clipHeight;
          const insideB=keepAbove ? b[1]>=clipHeight : b[1]<=clipHeight;
          if(insideA) out.push(a);
          if(insideA!==insideB){const t=(clipHeight-a[1])/(b[1]-a[1]);out.push([a[0]+t*(b[0]-a[0]),clipHeight,a[2]+t*(b[2]-a[2])]);}
        }
        poly=out;if(!poly.length)break;
      }
      if(poly.length<2)continue;
      let sign=0, inside=true, area=0;
      for(let k=0;k<poly.length;k++){
        const a=poly[k],b=poly[(k+1)%poly.length],dx=b[0]-a[0],dz=b[2]-a[2],len=dx*dx+dz*dz;
        area+=a[0]*b[2]-b[0]*a[2];
        if(len>1e-12){
          const t=Math.max(0,Math.min(1,((x-a[0])*dx+(z-a[2])*dz)/len));
          if((x-a[0]-t*dx)**2+(z-a[2]-t*dz)**2<radius**2)return true;
          const cross=dx*(z-a[2])-dz*(x-a[0]);
          if(Math.abs(cross)>1e-8){if(sign && Math.sign(cross)!==sign)inside=false;sign=Math.sign(cross);}
        }
      }
      if(inside && sign && Math.abs(area)>1e-8 && poly.length>=3) return true;
    }
    return false;
  }

  // A powered car with a separate travel velocity. This retains some lateral
  // momentum in turns while grip pulls it back toward the nose of the car.
  function drive(car, steer, dt, profile = profiles.medium, backing = false, brake = false) {
    const speed = Math.hypot(car.vx, car.vz);
    if(car.grounded===false) {
      // In the air the wheels cannot propel or brake against the ground.
      // Keep momentum, with only modest steering and air resistance.
      car.angle += steer * profile.turn * .12 * dt;
      const drag=Math.exp(-.025*dt);car.vx*=drag;car.vz*=drag;
      car.speed=Math.hypot(car.vx,car.vz);
      car.roll=(car.roll||0)*Math.exp(-2*dt);
      car.pitch=(car.pitch||0)*Math.exp(-2*dt);
      return;
    }
    car.angle += steer * profile.turn * (0.6 + 0.4 * Math.min(speed / 12, 1)) * (backing ? -1 : 1) * dt;
    const fx = -Math.sin(car.angle), fz = -Math.cos(car.angle);
    const forward = car.vx * fx + car.vz * fz;
    const lateralX = car.vx - forward * fx, lateralZ = car.vz - forward * fz;
    const approach=(value,target,amount)=>value<target?Math.min(value+amount,target):Math.max(value-amount,target);
    let nextForward;
    if(brake) nextForward = approach(forward,0,34*dt);
    else if(backing) nextForward = approach(forward,-6,20*dt);
    else {
      const damping=Math.exp(-profile.drag*dt);
      nextForward = forward*damping + profile.engine*(1-damping)/profile.drag;
    }
    const grip = Math.exp(-(brake ? 7 : profile.grip) * dt);
    car.vx = fx * nextForward + lateralX * grip;
    car.vz = fz * nextForward + lateralZ * grip;
    if(brake && Math.hypot(car.vx,car.vz)<0.05) car.vx=car.vz=0;
    car.speed = Math.hypot(car.vx, car.vz);
    const desiredRoll = steer * Math.min(speed / 15, 1) * 0.09;
    car.roll = (car.roll || 0) + (desiredRoll - (car.roll || 0)) * (1 - Math.exp(-7 * dt));
    const pitch = brake ? -0.07 : (!backing && nextForward > forward + .01 ? 0.035 : 0);
    car.pitch = (car.pitch || 0) + (pitch-(car.pitch || 0))*(1-Math.exp(-6*dt));
  }

  // Cover the actual model footprint with overlapping circles. A small
  // conservative margin prevents corners or long truck noses crossing a wall.
  function carBlocked(walls, car, x, z) {
    if (!walls) return false;
    const f = car.footprint || {minX:-.8,maxX:.8,minZ:-1.6,maxZ:1.6,height:1.35};
    const nx=Math.max(1,Math.ceil((f.maxX-f.minX)/.75));
    const nz=Math.max(1,Math.ceil((f.maxZ-f.minZ)/.75));
    const dx=(f.maxX-f.minX)/nx, dz=(f.maxZ-f.minZ)/nz;
    const radius=Math.hypot(dx,dz)/2+.06;
    const fx=-Math.sin(car.angle), fz=-Math.cos(car.angle);
    const rx=-Math.cos(car.angle), rz=Math.sin(car.angle);
    for(let i=0;i<nx;i++) for(let j=0;j<nz;j++) {
      const lateral=f.minX+(i+.5)*dx, forward=f.minZ+(j+.5)*dz;
      if(wallAt(walls,x+rx*lateral+fx*forward,car.y,z+rz*lateral+fz*forward,radius,f.height))return true;
    }
    return false;
  }

  // Substeps prevent tunneling. Obstacles remain solid; a glancing hit keeps
  // tangential momentum instead of bouncing to a complete stop.
  function move(car, dt, walls) {
    const steps = Math.max(1, Math.ceil(Math.hypot(car.vx, car.vz) * dt / 0.35));
    let impact = 0;
    for (let i = 0; i < steps; i++) {
      const dx = car.vx * dt / steps, dz = car.vz * dt / steps;
      if (!carBlocked(walls, car, car.x + dx, car.z + dz)) { car.x += dx; car.z += dz; continue; }
      const canX = !carBlocked(walls, car, car.x + dx, car.z);
      const canZ = !carBlocked(walls, car, car.x, car.z + dz);
      if (canX && Math.abs(dx) > 1e-8) { car.x += dx; impact = Math.max(impact, Math.abs(car.vz)); car.vz = 0; }
      else if (canZ && Math.abs(dz) > 1e-8) { car.z += dz; impact = Math.max(impact, Math.abs(car.vx)); car.vx = 0; }
      else { impact = Math.max(impact, Math.hypot(car.vx, car.vz)); car.vx = 0; car.vz = 0; break; }
    }
    car.speed = Math.hypot(car.vx, car.vz);
    return impact;
  }

  function applyImpact(car, impact, profile) {
    if(car.health===undefined)car.health=100;
    if(impact>4 && !(car.damageCooldown>0)) {
      car.health=Math.max(0,car.health-(impact-4)*1.3/(profile?.mass||1));
      car.damageCooldown=.45;
      car.bounceVelocity=Math.min(2.2,(car.bounceVelocity||0)+impact*.05);
      if(car.health===0)car.wrecked=true;
    }
  }
  function suspension(car,dt) {
    const y=car.bounce||0,v=car.bounceVelocity||0;
    car.bounceVelocity=v+(-45*y-10*v)*dt;
    car.bounce=Math.max(-.18,Math.min(.22,y+car.bounceVelocity*dt));
    car.damageCooldown=Math.max(0,(car.damageCooldown||0)-dt);
  }
  function step(car, steer, dt, profile = profiles.medium, walls, input = {}) {
    if(car.wrecked){car.vx=car.vz=car.speed=0;suspension(car,dt);return 0;}
    const backing = !!input.reverse;
    const previousAngle = car.angle;
    drive(car, steer, dt, profile, backing, !!input.brake);
    if (carBlocked(walls, car, car.x, car.z)) car.angle = previousAngle;
    const impact = move(car, dt, walls);
    applyImpact(car,impact,profile);suspension(car,dt);
    return impact;
  }

  // Approximate vertical dynamics on sampled terrain. The ground callback
  // supplies world height or null. Momentum is carried over a crest or ledge;
  // gravity takes over until the descending car crosses a drivable surface.
  // This is an arcade approximation, not the original game physics.
  function verticalStep(car, dt, ground, profile=profiles.medium, previousPosition=null) {
    if(!(dt>0))return 0;
    let height=ground(car.x,car.z,car.y);
    // A vertical step too high to drive onto is a barrier, not a teleport up
    // to a roof. Revert only this movement substep; no automatic backing.
    if(car.grounded!==false && previousPosition && Number.isFinite(height) && height>car.y+.8){
      car.x=previousPosition.x;car.z=previousPosition.z;car.vx=0;car.vz=0;car.speed=0;
      height=ground(car.x,car.z,car.y);
    }
    const surface=Number.isFinite(height)?height:null;
    let landing=0;
    if(car.grounded!==false) {
      const oldY=car.y, slopeVelocity=car.vy||0;
      const predicted=oldY+slopeVelocity*dt-12*dt*dt;
      const crest=slopeVelocity>1.5 && surface!==null && predicted>surface+.01;
      const ledge=surface===null || surface<oldY-.35;
      if(crest || ledge){
        car.grounded=false;
        // Carry the previous ground slope's vertical momentum across takeoff.
        car.vy=slopeVelocity;
      } else if(surface!==null) {
        car.y=surface;
        car.vy=(surface-oldY)/dt;
        car.airborne=0;
      }
    }
    if(car.grounded===false) {
      const oldY=car.y, vy=car.vy||0;
      car.y+=vy*dt-12*dt*dt;
      car.vy=vy-24*dt;
      // A rising ramp can move under an airborne car between substeps. Use
      // the previous horizontal sample to detect that crossing without
      // snapping a vehicle up through an overhead surface.
      const previousGround=previousPosition?ground(previousPosition.x,previousPosition.z,oldY):null;
      const crossedSlope=surface!==null && previousGround!==null && Number.isFinite(previousGround) &&
        previousGround<=oldY+.06 && surface-oldY<=.8;
      if(surface!==null && (oldY>=surface-.06 || crossedSlope) && car.y<=surface) {
        landing=Math.max(0,-car.vy);
        car.y=surface;car.vy=0;car.grounded=true;car.airborne=0;
        if(landing>2){
          car.bounce=Math.max(-.18,-landing*.025);
          car.bounceVelocity=Math.min(1.8,landing*.13);
          applyImpact(car,Math.max(0,landing-3),profile);
        }
      } else car.airborne=Math.max(0,surface===null?car.airborne||0:car.y-surface);
    }
    // Sample fore/aft and side-to-side beneath the body for visible slope and
    // banking. Do not snap to a different level or tip toward nearby walls.
    if(car.grounded!==false && surface!==null){
      const f=car.footprint||{minX:-.8,maxX:.8,minZ:-1.6,maxZ:1.6};
      const halfLength=Math.max(.7,Math.min(2,(f.maxZ-f.minZ)*.35));
      const halfWidth=Math.max(.5,Math.min(1.1,(f.maxX-f.minX)*.35));
      const fx=-Math.sin(car.angle),fz=-Math.cos(car.angle),rx=-Math.cos(car.angle),rz=Math.sin(car.angle);
      const sample=(x,z)=>{const h=ground(x,z,car.y);return Number.isFinite(h)&&Math.abs(h-car.y)<2?h:car.y;};
      const front=sample(car.x+fx*halfLength,car.z+fz*halfLength),back=sample(car.x-fx*halfLength,car.z-fz*halfLength);
      const right=sample(car.x+rx*halfWidth,car.z+rz*halfWidth),left=sample(car.x-rx*halfWidth,car.z-rz*halfWidth);
      const pitch=Math.max(-.45,Math.min(.45,Math.atan2(front-back,2*halfLength)));
      const roll=Math.max(-.3,Math.min(.3,Math.atan2(right-left,2*halfWidth)));
      const blend=1-Math.exp(-8*dt);
      car.terrainPitch=(car.terrainPitch||0)+(pitch-(car.terrainPitch||0))*blend;
      car.terrainRoll=(car.terrainRoll||0)+(roll-(car.terrainRoll||0))*blend;
      // Project a modest gravity force along the sampled surface. This gives
      // hills a physical effect without imposing a rigid speed limit.
      if(!car.wrecked){
        const gradeF=Math.max(-.6,Math.min(.6,(front-back)/(2*halfLength)));
        const gradeR=Math.max(-.45,Math.min(.45,(right-left)/(2*halfWidth)));
        car.vx-=(fx*gradeF+rx*gradeR)*8*dt;
        car.vz-=(fz*gradeF+rz*gradeR)*8*dt;
        car.speed=Math.hypot(car.vx,car.vz);
      }
    }
    return landing;
  }

  // The recovered model faces +Z, while the prototype's forward vector is -Z.
  function modelVertex(car, x, y, z) {
    const roll = (car.roll || 0)+(car.terrainRoll || 0), pivot = 0.35;
    const pitch = (car.pitch || 0)+(car.terrainPitch || 0);
    const py = (y - pivot) * Math.cos(pitch) + z * Math.sin(pitch);
    z = z * Math.cos(pitch) - (y - pivot) * Math.sin(pitch);
    const tiltedX = x * Math.cos(roll) - py * Math.sin(roll);
    const tiltedY = pivot + x * Math.sin(roll) + py * Math.cos(roll);
    const c = Math.cos(car.angle + Math.PI), s = Math.sin(car.angle + Math.PI);
    return [car.x + tiltedX * c + z * s, car.y + (car.bounce || 0) + tiltedY, car.z - tiltedX * s + z * c];
  }

  const api = {profiles, createWalls, wallAt, carBlocked, drive, move, applyImpact, suspension, step, verticalStep, modelVertex};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.DrivingPhysics = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
