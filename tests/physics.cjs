const assert = require('node:assert/strict');
const physics = require('../game/physics.js');

// A vertical wall at z=-5 and a floor. Both windings should behave alike.
const verts = new Float32Array([-10,0,-5, 10,0,-5, 10,3,-5, -10,3,-5,
                              -20,0,-20, 20,0,-20, 20,0,20, -20,0,20]);
const indices = new Uint32Array([0,1,2,0,2,3,4,5,6,4,6,7]);
const walls = physics.createWalls(verts, indices);
assert.equal(physics.wallAt(walls,0,0,-5), true);
assert.equal(physics.wallAt(walls,0,0,-3), false);
assert.equal(physics.wallAt(walls,0,4,-5), false);
let car={x:0,y:0,z:0,angle:0,speed:30};
assert.equal(physics.move(car,0.3,walls),true,'fast movement must not tunnel');
assert(car.z > -5 && car.speed < 0,'impact stops and rebounds');
let reverse={x:0,y:0,z:0,angle:0,speed:-10};
physics.move(reverse,0.2,walls);assert(reverse.z>0,'reverse moves backward');
const front=physics.modelVertex({x:0,y:0,z:0,angle:0},0,0,1);
assert(front[2]<0,'front of +Z model must point in the -Z forward direction');
const rotated=physics.modelVertex({x:0,y:0,z:0,angle:Math.PI/2},0,0,1);
assert(rotated[0]<0,'front must follow the turned forward direction');
let speed=0;for(let i=0;i<400;i++)speed=physics.velocity(speed,1,0.05);
assert(speed>=35&&speed<=36,'prototype reaches a higher top speed');
const slowed=physics.velocity(20,-1,0.05);assert(slowed<20,'reverse first brakes forward motion');
console.log('Prototype physics tests passed.');
