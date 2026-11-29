const assert=require('node:assert/strict');
const chunks=require('../game/chunks.js');
const physics=require('../game/physics.js');
const vertices=new Float32Array([0,0,0, 10,0,0, 10,4,0, 0,4,0, 0,0,10, 10,0,10]);
const indices=new Uint32Array([0,1,2,0,2,3]);
const grid=chunks.create(vertices), base=physics.createWalls(vertices,indices), walls={grid,base,gridApi:chunks};
assert.deepEqual(chunks.chunkAt(grid,1,1),[0,0]);
assert.deepEqual(chunks.chunkAt(grid,grid.width+1,1),[1,0]);
assert.deepEqual(chunks.chunkAt(grid,-1,-1),[-1,-1]);
for(const [x,z] of [[1,1],[grid.width+1,1],[-1,-1],[1,grid.depth+1],[1,-grid.depth-1]]){
 const near=chunks.nearby(grid,x,z);assert.equal(near.length,9);assert.equal(new Set(near.map(c=>c.x+','+c.z)).size,9);
}
for(const [ox,oz] of [[0,0],[grid.width,0],[-grid.width,0],[0,grid.depth],[0,-grid.depth]]){
 assert(physics.wallAt(walls,5+ox,0,oz,.5),'wall collision repeats in all directions');
 assert(!physics.wallAt(walls,5+ox,0,oz+5,.5),'open road stays clear');
}
assert.equal(chunks.candidates(grid,15,5).length,0,'seam does not invent wall geometry');
console.log('Chunk grid and repeated collision tests passed.');
