// The original procedural scene rules are not yet decoded. This repeats the
// recovered geometry in a bounded 3x3 render window with an asphalt seam.
(function(root){
 'use strict';
 const SEAM=32;
 function create(vertices){
  let minX=Infinity,maxX=-Infinity,minZ=Infinity,maxZ=-Infinity;
  for(let i=0;i<vertices.length;i+=3){minX=Math.min(minX,vertices[i]);maxX=Math.max(maxX,vertices[i]);minZ=Math.min(minZ,vertices[i+2]);maxZ=Math.max(maxZ,vertices[i+2]);}
  if(!Number.isFinite(minX)||maxX-minX<1||maxZ-minZ<1)throw Error('Map has no usable horizontal extent');
  return {minX,maxX,minZ,maxZ,width:maxX-minX+SEAM,depth:maxZ-minZ+SEAM};
 }
 function chunkAt(grid,x,z){return [Math.floor((x-grid.minX)/grid.width),Math.floor((z-grid.minZ)/grid.depth)];}
 function nearby(grid,x,z){
  const [cx,cz]=chunkAt(grid,x,z),out=[];
  for(let dx=-1;dx<=1;dx++)for(let dz=-1;dz<=1;dz++)out.push({x:cx+dx,z:cz+dz,ox:(cx+dx)*grid.width,oz:(cz+dz)*grid.depth});
  return out;
 }
 function candidates(grid,x,z,radius=0){return nearby(grid,x,z).filter(c=>x>=grid.minX+c.ox-radius&&x<=grid.maxX+c.ox+radius&&z>=grid.minZ+c.oz-radius&&z<=grid.maxZ+c.oz+radius);}
 const api={create,chunkAt,nearby,candidates,SEAM};
 if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.ChunkGrid=api;
})(typeof globalThis!=='undefined'?globalThis:this);
