const assert = require('node:assert/strict');
const physics = require('../game/physics.js');
const camera = require('../game/camera.js');
const verts = new Float32Array([-10,0,-5, 10,0,-5, 10,3,-5, -10,3,-5,
                              -20,0,-20, 20,0,-20, 20,0,20, -20,0,20,
                               -2,0,5, 2,0,5, 2,.8,5, -2,.8,5]);
const indices = new Uint32Array([0,1,2,0,2,3,4,5,6,4,6,7,8,9,10,8,10,11]);
const walls = physics.createWalls(verts, indices);
assert.equal(physics.wallAt(walls,0,0,-5), true);
assert.equal(physics.wallAt(walls,0,0,-3), false);
assert.equal(physics.wallAt(walls,0,4,-5), false);
assert.equal(physics.wallAt(walls,0,0,5), true, 'low fence segments remain solid');
const curbVertices=new Float32Array([-3,0,0, 3,0,0, 3,.1,0, -3,.1,0]);
const curb=physics.createWalls(curbVertices,new Uint32Array([0,1,2,0,2,3]));
assert(!physics.wallAt(curb,0,0,0), 'low road and sidewalk edges do not block driving');
let car={x:0,y:0,z:0,angle:0,speed:30,vx:0,vz:-30};
assert(physics.move(car,0.3,walls)>10,'fast movement hits rather than tunnels');
assert(car.z > -5 && car.speed === 0,'solid head-on impact stops car');
let trapped={x:0,y:0,z:-2.9,angle:0,speed:0,vx:0,vz:0,roll:0,blocked:0,backing:0};
let didBack=false;
for(let i=0;i<100;i++){physics.step(trapped,0,.05,physics.profiles.medium,walls);if(trapped.vz>0.1)didBack=true;}
assert(didBack,'automatic driving backs away from a head-on wall');
let sliding={x:0,y:0,z:-2.9,angle:0,speed:0,vx:10,vz:-10};
physics.move(sliding,0.2,walls);
assert(sliding.x > 0 && sliding.vx > 0,'glancing impacts preserve tangential momentum');
const front=physics.modelVertex({x:0,y:0,z:0,angle:0},0,0,1);
assert(front[2]<0,'front points forward');
for (const [name, profile] of Object.entries(physics.profiles)) {
  let driver={x:0,y:0,z:0,angle:0,speed:0,vx:0,vz:0,roll:0};
  for(let i=0;i<200;i++)physics.drive(driver,0,.05,profile);
  assert(Math.abs(driver.speed*3.6-profile.maxKmh)<1e-7, `${name} reaches its exact speed tier`);
  physics.drive(driver,1,.05,profile);
  assert(driver.angle>0 && driver.vz<0 && driver.vx<0, 'turning retains forward momentum');
  assert(driver.roll<0, 'body leans while steering');
  const forward=[-Math.sin(driver.angle),-Math.cos(driver.angle)];
  assert(Math.abs(driver.vx*forward[1]-driver.vz*forward[0])>0.01, 'movement direction lags facing angle');
  for(let i=0;i<60;i++) {
    physics.drive(driver,1,.05,profile);
    assert(driver.speed*3.6<=profile.maxKmh+1e-8, 'speed cap applies during drifts');
  }
  assert(driver.speed>10 && Number.isFinite(driver.speed),'sustained turning remains controlled');
}
let stopped={x:0,y:0,z:0,angle:0,speed:25,vx:0,vz:-25,roll:0,pitch:0};
for(let i=0;i<100;i++)physics.step(stopped,0,.05,physics.profiles.medium,null,{brake:true});
assert.equal(stopped.speed,0,'brake reaches and holds a complete stop');
assert(stopped.pitch<0,'braking dips the nose');
for(let i=0;i<100;i++)physics.step(stopped,0,.05,physics.profiles.medium,null,{reverse:true});
assert(stopped.vz>0 && stopped.speed<=6.000001,'both-steer reverse goes backward');
let switched={x:0,y:0,z:0,angle:0,vx:20,vz:-30,speed:36,roll:0};
physics.step(switched,0,.05,physics.profiles.slow,null,{});
assert(Math.hypot(switched.vx,switched.vz)*3.6<=65+1e-8,'changing tier clamps total velocity immediately');
const tilted=physics.modelVertex({x:0,y:0,z:0,angle:0,roll:.1},1,1,0);
const level=physics.modelVertex({x:0,y:0,z:0,angle:0,roll:0},1,1,0);
assert(tilted[1]>level[1], 'roll affects the rendered car body');
const c=camera.reset({x:0,y:0,z:0});
let target={x:10,y:0,z:0,vx:30,vz:0,airborne:0};
camera.update(c,target,.05);
assert(c.x>0 && c.x<10,'camera follows with lag');
for(let i=0;i<100;i++)camera.update(c,target,.05);
assert(c.x>15.9&&c.x<16.1,'camera leads in velocity direction');
assert(c.zoom>1.1&&c.zoom<1.14,'camera zooms at speed');
camera.update(c,target,.01,25);assert(c.shake>0,'heavy collision shakes camera');
for(let i=0;i<100;i++)camera.update(c,target,.05);
assert(c.shake<.001,'shake decays');
const jump=camera.reset(target);camera.update(jump,{...target,vx:0,airborne:3},1);
assert(jump.zoom>1.1,'airborne height contributes to zoom when supplied');
console.log('Prototype physics and camera tests passed.');
