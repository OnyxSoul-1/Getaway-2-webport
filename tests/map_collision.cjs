// Regression checks against the bundled recovered map, in addition to synthetic walls.
const fs=require('node:fs'),assert=require('node:assert/strict'),physics=require('../game/physics.js');
const data=fs.readFileSync('game/assets/smalltown.g2map');
assert.equal(data.subarray(0,4).toString(),'G2M2');
const n=data.readUInt32LE(4),count=data.readUInt32LE(8),vertices=new Float32Array(n*3),indices=new Uint32Array(count);
for(let i=0;i<vertices.length;i++)vertices[i]=data.readFloatLE(12+i*4);
for(let i=0;i<count;i++)indices[i]=data.readUInt32LE(12+n*20+i*4);
const walls=physics.createWalls(vertices,indices);
assert(physics.wallAt(walls,-236,0,-85,.15),'recovered parking-lot fence is solid');
assert(physics.wallAt(walls,-42,0,-94,.15),'recovered wall near user screenshot is solid');
const car={x:-236,y:0,z:-80,angle:0,vx:0,vz:-30,speed:30};
assert(physics.move(car,.3,walls)>0,'car collides with recovered fence at speed');
assert(car.z>-85,'car must not tunnel through the recovered fence');
console.log('Recovered map collision regression tests passed.');
