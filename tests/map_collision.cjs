// Regression checks against the bundled recovered map, in addition to synthetic walls.
const fs=require('node:fs'),assert=require('node:assert/strict'),physics=require('../game/physics.js');
const data=fs.readFileSync('game/assets/smalltown.g2map');
assert.equal(data.subarray(0,4).toString(),'G2M2');
const n=data.readUInt32LE(4),count=data.readUInt32LE(8),vertices=new Float32Array(n*3),indices=new Uint32Array(count);
for(let i=0;i<vertices.length;i++)vertices[i]=data.readFloatLE(12+i*4);
for(let i=0;i<count;i++)indices[i]=data.readUInt32LE(12+n*20+i*4);
const walls=physics.createWalls(vertices,indices);
assert(!physics.wallAt(walls,-236,0,-85,.15),'flat parking lot markings are not walls');
assert(!physics.wallAt(walls,-42,0,-94,.15),'low road marking near screenshot is not a wall');
assert(physics.wallAt(walls,-39,0,-94,.15),'nearby substantial vertical structure remains solid');
const car={x:-46,y:0,z:-94,angle:-Math.PI/2,vx:30,vz:0,speed:30};
assert(physics.move(car,.3,walls)>0,'car collides with a recovered vertical structure at speed');
assert(car.x<-39,'car must not tunnel through the structure');
const chunks=require('../game/chunks.js'),grid=chunks.create(vertices),repeated={grid,base:walls,gridApi:chunks};
for (const [dx,dz] of [[-1,0],[1,0],[0,-1],[0,1]]) {
  const x=dx ? (dx>0?grid.minX+grid.width-4:grid.minX+4) : grid.maxX+chunks.SEAM/2;
  const z=dz ? (dz>0?grid.minZ+grid.depth-4:grid.minZ+4) : grid.maxZ+chunks.SEAM/2;
  const vehicle={x,y:0,z,angle:Math.atan2(-dx,-dz),vx:dx*30,vz:dz*30,speed:30};
  assert.equal(physics.move(vehicle,.3,repeated),0,'connector road is clear across every chunk boundary');
  assert(Math.hypot(vehicle.x-x,vehicle.z-z)>8.9,'vehicle crosses chunk boundary');
}
assert(physics.wallAt(repeated,-39+grid.width,0,-94,.15),'repeated structure has corresponding collision');
console.log('Recovered map collision regression tests passed.');
