'use strict';
const canvas=document.querySelector('#world'), gl=canvas.getContext('webgl2',{antialias:true,stencil:true});
const overlay=document.querySelector('#overlay'), message=document.querySelector('#message'), detail=document.querySelector('#detail');
const bindingDefaults=GameControls.defaults;
let bindings=Object.fromEntries(Object.entries(bindingDefaults).map(([k,v])=>[k,[...v]]));
try{const saved=JSON.parse(localStorage.getItem('g2-controls')||'null');if(saved&&typeof saved==='object')for(const key of Object.keys(bindings))if(typeof saved[key]==='string' && /^[A-Za-z0-9]+$/.test(saved[key]))bindings[key][0]=saved[key];}catch(_){}
const input=GameControls.create(bindings);
const settings=document.querySelector('#settings'),mode=document.querySelector('#control-mode');
let controlMode='keyboard';try{controlMode=localStorage.getItem('g2-control-mode')||(matchMedia('(pointer: coarse)').matches?'touch':'keyboard');}catch(_){}
mode.value=controlMode==='touch'?'touch':'keyboard';
function updateMode(){document.querySelector('.frame').classList.toggle('touch-enabled',mode.value==='touch');input.clear();try{localStorage.setItem('g2-control-mode',mode.value)}catch(_){}}
updateMode();
function refreshBindings(){for(const action of Object.keys(bindings))document.querySelector('#bind-'+action).value=bindings[action][0];}
refreshBindings();
let terrain=null, indexCount=0, mapVertices=null, mapIndices=null, cells=new Map(), previous=0, mapDownloadUrl=null, carGeometry=null, walls=null, chunkGrid=null, seamBuffer=null, seamVertices=0, fallbackLevel=-2, emptyFillCells=new Set(), largeGeometryBounds=[];
const palettes={map:null,car:null};
const car={x:-48,y:0,z:-45,angle:0,speed:0,vx:0,vz:0,roll:0,pitch:0,wheelSpin:0,wheelSteer:0,blocked:0,backing:0,health:100,wrecked:false,bounce:0,bounceVelocity:0,damageCooldown:0};
let camera=ChaseCamera.reset(car), roster=[], carRequest=0, mapRequest=0, spawn={x:-48,z:-45}, spawnHints=[[-48,-45]], itemHeld=false, itemNotice=0, effects=DrivingEffects.create(),activeCarId='50sCruiser';
const bodyPalette={'50sCruiser':[123/255,202/255,1], '90sSedan':[31/255,81/255,100/255], Ambulance:[1,1,1],AmericanTruck:[243/255,139/255,36/255],Beamer:[188/255,188/255,188/255],Bigwing:[232/255,162/255,239/255],Taxi:[231/255,182/255,1/255]};
const paintColors={red:[1,.12,.10],yellow:[1,.78,.06],blue:[.04,.55,1],police:[.92,.94,.96]};
function fail(msg){overlay.hidden=false;message.textContent='Map not ready';detail.textContent=msg;document.querySelector('#load-help').hidden=false;}
function shader(type,source){const s=gl.createShader(type);gl.shaderSource(s,source);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));return s;}
function initGL(){
 const p=gl.createProgram();gl.attachShader(p,shader(gl.VERTEX_SHADER,`#version 300 es
 in vec3 position; in vec2 texcoord; uniform mat4 viewProjection; uniform vec3 worldOffset; out vec3 worldPosition; out vec2 uv;
 void main(){worldPosition=position+worldOffset;uv=texcoord;gl_Position=viewProjection*vec4(worldPosition,1.0);}`));
 gl.attachShader(p,shader(gl.FRAGMENT_SHADER,`#version 300 es
 precision highp float; in vec3 worldPosition; in vec2 uv; uniform vec3 baseColor; uniform bool usePalette; uniform bool xray; uniform bool outline; uniform bool occluderPass; uniform float occluderFloor; uniform float opacity; uniform bool recolor; uniform vec3 paintSource; uniform vec3 paintColor; uniform bool policePaint; uniform float carHeight; uniform sampler2D palette; out vec4 color;
 void main(){if(occluderPass && worldPosition.y < occluderFloor)discard;if(xray){color=outline?vec4(.02,.16,.22,1.):vec4(.18,.9,1.,1.);return;}vec3 n=normalize(cross(dFdx(worldPosition),dFdy(worldPosition)));float light=.53+.47*abs(dot(n,normalize(vec3(.35,.85,.4))));vec3 albedo=usePalette?texture(palette,uv).rgb:baseColor;
 if(recolor && distance(albedo,paintSource)<.065){albedo=paintColor;if(policePaint && worldPosition.y-carHeight<.75)albedo=vec3(.035,.05,.07);}
 color=vec4(albedo*light,opacity);}`));
 gl.linkProgram(p);if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p));gl.useProgram(p);return {program:p,position:gl.getAttribLocation(p,'position'),uv:gl.getAttribLocation(p,'texcoord'),vp:gl.getUniformLocation(p,'viewProjection'),color:gl.getUniformLocation(p,'baseColor'),usePalette:gl.getUniformLocation(p,'usePalette'),palette:gl.getUniformLocation(p,'palette'),xray:gl.getUniformLocation(p,'xray'),outline:gl.getUniformLocation(p,'outline'),offset:gl.getUniformLocation(p,'worldOffset'),occluder:gl.getUniformLocation(p,'occluderPass'),occluderFloor:gl.getUniformLocation(p,'occluderFloor'),opacity:gl.getUniformLocation(p,'opacity'),recolor:gl.getUniformLocation(p,'recolor'),paintSource:gl.getUniformLocation(p,'paintSource'),paintColor:gl.getUniformLocation(p,'paintColor'),policePaint:gl.getUniformLocation(p,'policePaint'),carHeight:gl.getUniformLocation(p,'carHeight')};
}
let program;
function usePalette(texture, hasUv){
 const active=!!texture&&!!hasUv;gl.uniform1i(program.usePalette,active?1:0);
 if(active){gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,texture);gl.uniform1i(program.palette,0);}
}
function loadPalette(url,key){
 const img=new Image();img.onload=()=>{const texture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,texture);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,img);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);palettes[key]=texture;};img.src=url;
}
function vecNorm(a){const l=Math.hypot(...a)||1;return a.map(x=>x/l)}
function cross(a,b){return [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]}
function matrix(){
 const {target,eye}=ChaseCamera.pose(camera), z=vecNorm(eye.map((x,i)=>x-target[i])), x=vecNorm(cross([0,1,0],z)), y=cross(z,x);
 const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);const view=[x[0],y[0],z[0],0,x[1],y[1],z[1],0,x[2],y[2],z[2],0,-dot(x,eye),-dot(y,eye),-dot(z,eye),1];
 const aspect=canvas.width/canvas.height, n=.1, f=500, focal=1/Math.tan(40*Math.PI/360);
 const proj=[focal/aspect,0,0,0,0,focal,0,0,0,0,(f+n)/(n-f),-1,0,0,2*f*n/(n-f),0];
 const out=new Float32Array(16);for(let col=0;col<4;col++)for(let row=0;row<4;row++){let v=0;for(let k=0;k<4;k++)v+=proj[k*4+row]*view[col*4+k];out[col*4+row]=v;}return out;
}
function buildCells(){cells=new Map();largeGeometryBounds=[];const step=16;
 for(let i=0;i<mapIndices.length;i+=3){let a=mapIndices[i]*3,b=mapIndices[i+1]*3,c=mapIndices[i+2]*3;let x0=Math.floor(Math.min(mapVertices[a],mapVertices[b],mapVertices[c])/step),x1=Math.floor(Math.max(mapVertices[a],mapVertices[b],mapVertices[c])/step),z0=Math.floor(Math.min(mapVertices[a+2],mapVertices[b+2],mapVertices[c+2])/step),z1=Math.floor(Math.max(mapVertices[a+2],mapVertices[b+2],mapVertices[c+2])/step);if((x1-x0+1)*(z1-z0+1)>256){largeGeometryBounds.push([x0,x1,z0,z1]);continue;}for(let x=x0;x<=x1;x++)for(let z=z0;z<=z1;z++){let key=x+','+z;if(!cells.has(key))cells.set(key,[]);cells.get(key).push(i)}}
}
function groundLocal(x,z,reference){let list=cells.get(Math.floor(x/16)+','+Math.floor(z/16));if(!list)return null;let best=null,dist=Infinity;
 for(let j=0;j<list.length;j++){let i=list[j],a=mapIndices[i]*3,b=mapIndices[i+1]*3,c=mapIndices[i+2]*3;let ax=mapVertices[a],az=mapVertices[a+2],bx=mapVertices[b],bz=mapVertices[b+2],cx=mapVertices[c],cz=mapVertices[c+2];let d=(bz-cz)*(ax-cx)+(cx-bx)*(az-cz);if(Math.abs(d)<1e-7)continue;
 // Only upward-facing walkable slopes support the car, not wall fragments.
 let aby=mapVertices[b+1]-mapVertices[a+1],acy=mapVertices[c+1]-mapVertices[a+1],abx=bx-ax,abz=bz-az,acx=cx-ax,acz=cz-az;
 let nx=aby*acz-abz*acy,ny=abz*acx-abx*acz,nz=abx*acy-aby*acx;
 if(Math.abs(ny)/(Math.hypot(nx,ny,nz)||1)<.35)continue;
 let u=((bz-cz)*(x-cx)+(cx-bx)*(z-cz))/d,v=((cz-az)*(x-cx)+(ax-cx)*(z-cz))/d;if(u<0||v<0||u+v>1)continue;let h=u*mapVertices[a+1]+v*mapVertices[b+1]+(1-u-v)*mapVertices[c+1],distance=Math.abs(h-reference);if(distance<dist){best=h;dist=distance;}}
 return best;
}
function ground(x,z,reference){
 if(!chunkGrid)return groundLocal(x,z,reference);
 let best=null,dist=Infinity;
 const candidates=ChunkGrid.candidates(chunkGrid,x,z);
 for(const tile of candidates){
  const lx=x-tile.ox,lz=z-tile.oz,h=groundLocal(lx,lz,reference);
  if(h!==null&&Math.abs(h-reference)<dist){best=h;dist=Math.abs(h-reference);}
  else if(h===null&&emptyFillCells.has(Math.floor(lx/16)+','+Math.floor(lz/16))&&Math.abs(reference)<dist){best=0;dist=Math.abs(reference);}
 }
 // Missing scene geometry is not a real cliff. Keep a drivable zero-height
 // approximation where no surface was recovered; actual lower geometry still
 // wins when it is present. This does not reconstruct the original terrain.
 // At the very bottom of the scene use the low visible safety floor instead
 // of falling forever beneath an unrecovered or overhead surface.
 if(reference<fallbackLevel+1 && (best===null || best>reference+1))return fallbackLevel;
 return best===null?0:best;
}
function parseGeometry(buffer){
 if(buffer.byteLength<12||buffer.byteLength>80*1024*1024)throw Error('Geometry file size is invalid.');const d=new DataView(buffer);const magic=d.getUint32(0,true), hasUv=magic===0x324d3247;if(magic!==0x504d3247&&!hasUv)throw Error('Not a G2 geometry file.');let n=d.getUint32(4,true),m=d.getUint32(8,true),indexOffset=12+n*(hasUv?20:12);if(!n||n>2000000||!m||m>6000000||m%3||indexOffset+m*4!==buffer.byteLength)throw Error('Geometry is invalid.');
 let vertices=new Float32Array(n*3),indices=new Uint32Array(m),uvs=hasUv?new Float32Array(n*2):null;for(let i=0;i<vertices.length;i++){vertices[i]=d.getFloat32(12+i*4,true);if(!Number.isFinite(vertices[i])||Math.abs(vertices[i])>1e7)throw Error('Geometry coordinates are invalid.');}if(uvs)for(let i=0;i<uvs.length;i++){uvs[i]=d.getFloat32(12+n*12+i*4,true);if(!Number.isFinite(uvs[i])||Math.abs(uvs[i])>1e7)throw Error('Texture coordinates are invalid.');}for(let i=0;i<m;i++){indices[i]=d.getUint32(indexOffset+i*4,true);if(indices[i]>=n)throw Error('Geometry index is invalid.');}
 return {vertices,indices,uvs};
}
function upload(buffer,hints=[[-48,-45]]){
 const {vertices,indices,uvs}=parseGeometry(buffer), m=indices.length;
 let vao=gl.createVertexArray();gl.bindVertexArray(vao);let vb=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,vb);gl.bufferData(gl.ARRAY_BUFFER,vertices,gl.STATIC_DRAW);gl.enableVertexAttribArray(program.position);gl.vertexAttribPointer(program.position,3,gl.FLOAT,false,0,0);
 let uvb=null;if(uvs){uvb=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,uvb);gl.bufferData(gl.ARRAY_BUFFER,uvs,gl.STATIC_DRAW);gl.enableVertexAttribArray(program.uv);gl.vertexAttribPointer(program.uv,2,gl.FLOAT,false,0,0);}else gl.disableVertexAttribArray(program.uv);
 let ib=gl.createBuffer();gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,ib);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,indices,gl.STATIC_DRAW);if(terrain){gl.deleteVertexArray(terrain.vao);gl.deleteBuffer(terrain.vb);gl.deleteBuffer(terrain.ib);if(terrain.uvb)gl.deleteBuffer(terrain.uvb)}terrain={vao,vb,ib,uvb};indexCount=m;mapVertices=vertices;mapIndices=indices;fallbackLevel=-2;for(let i=1;i<vertices.length;i+=3)fallbackLevel=Math.min(fallbackLevel,vertices[i]-.25);buildCells();chunkGrid=ChunkGrid.create(vertices);walls={base:DrivingPhysics.createWalls(vertices,indices),grid:chunkGrid,gridApi:ChunkGrid};buildSeams();spawnHints=hints;chooseSpawn();reset();
 if(mapDownloadUrl) URL.revokeObjectURL(mapDownloadUrl);
 mapDownloadUrl=URL.createObjectURL(new Blob([buffer],{type:'application/octet-stream'}));
 const save=document.querySelector('#save-map');save.href=mapDownloadUrl;save.hidden=false;overlay.hidden=true;
}
function chooseSpawn(){
 function clear(x,z){
  const y=groundLocal(x,z,0);
  if(y===null || Math.abs(y)>3)return false;
  const candidate={...car,x,z,y,angle:0};
  return !DrivingPhysics.carBlocked(walls,candidate,x,z) && !DrivingPhysics.carBlocked(walls,candidate,x,z-4);
 }
 for(const [x,z] of spawnHints)if(clear(x,z)){spawn={x,z};return;}
 // Cap the search for malformed or enormous custom maps.
 const stepX=Math.max(8,(chunkGrid.maxX-chunkGrid.minX)/60),stepZ=Math.max(8,(chunkGrid.maxZ-chunkGrid.minZ)/60);
 for(let z=chunkGrid.minZ+6;z<chunkGrid.maxZ-6;z+=stepZ)
  for(let x=chunkGrid.minX+6;x<chunkGrid.maxX-6;x+=stepX)
   if(clear(x,z)){spawn={x,z};return;}
 spawn={x:chunkGrid.maxX+ChunkGrid.SEAM/2,z:chunkGrid.maxZ+ChunkGrid.SEAM/2};
}
function buildSeams(){
 const g=chunkGrid, floor=[], lines=[], fill=[];emptyFillCells=new Set();
 function quad(out,x0,z0,x1,z1,y){out.push(x0,y,z0,x1,y,z0,x1,y,z1,x0,y,z0,x1,y,z1,x0,y,z1);}
 // Keep the fallback beneath below-zero map geometry, rather than hiding it.
 quad(floor,g.minX,g.minZ,g.maxX,g.maxZ,fallbackLevel-.12);
 // Only the artificial connector strips are at road height.
 quad(floor,g.maxX,g.minZ,g.minX+g.width,g.minZ+g.depth,-.12);
 quad(floor,g.minX,g.maxZ,g.maxX,g.minZ+g.depth,-.12);
 // Fill only completely empty spatial cells with a neutral grass-colored
 // placeholder. Never cover cells containing recovered triangles. These are
 // not recovered original roads, buildings, or procedural-map rules.
 const x0=Math.floor(g.minX/16),x1=Math.floor(g.maxX/16),z0=Math.floor(g.minZ/16),z1=Math.floor(g.maxZ/16);
 if((x1-x0+1)*(z1-z0+1)<=20000&&largeGeometryBounds.length<=128){
  for(let cx=x0;cx<=x1;cx++)for(let cz=z0;cz<=z1;cz++){
   const key=cx+','+cz;
   if(cells.has(key)||largeGeometryBounds.some(b=>cx>=b[0]&&cx<=b[1]&&cz>=b[2]&&cz<=b[3]))continue;
   const ax=Math.max(g.minX,cx*16),bx=Math.min(g.maxX,(cx+1)*16),az=Math.max(g.minZ,cz*16),bz=Math.min(g.maxZ,(cz+1)*16);
   if(ax<bx&&az<bz){emptyFillCells.add(key);quad(fill,ax,az,bx,bz,-.06);}
  }
 }
 // Dashed center lines on the two connector streets; the base is a single
 // continuous surface beneath both recovered terrain and the seam.
 const x=g.maxX+ChunkGrid.SEAM/2,z=g.maxZ+ChunkGrid.SEAM/2;
 for(let p=g.minZ;p<g.minZ+g.depth;p+=9)quad(lines,x-.12,p,x+.12,Math.min(p+4,g.minZ+g.depth),-.10);
 for(let p=g.minX;p<g.minX+g.width;p+=9)quad(lines,p,z-.12,Math.min(p+4,g.minX+g.width),z+.12,-.10);
 if(seamBuffer)gl.deleteBuffer(seamBuffer);seamBuffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,seamBuffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([...floor,...lines,...fill]),gl.STATIC_DRAW);seamVertices=floor.length/3;seamLines=lines.length/3;fillVertices=fill.length/3;
}
let seamLines=0,fillVertices=0;
function visibleChunks(){
 return ChunkGrid.nearby(chunkGrid,car.x,car.z).filter(c=>{
  const dx=Math.max(chunkGrid.minX+c.ox-camera.x,0,camera.x-(chunkGrid.minX+chunkGrid.width+c.ox));
  const dz=Math.max(chunkGrid.minZ+c.oz-camera.z,0,camera.z-(chunkGrid.minZ+chunkGrid.depth+c.oz));
  return Math.hypot(dx,dz)<65;
 });
}
function drawMap(chunks){
 gl.bindVertexArray(terrain.vao);gl.uniform3f(program.color,.66,.73,.52);usePalette(palettes.map,terrain.uvb);
 for(const c of chunks){gl.uniform3f(program.offset,c.ox,0,c.oz);gl.drawElements(gl.TRIANGLES,indexCount,gl.UNSIGNED_INT,0);}
 gl.uniform3f(program.offset,0,0,0);
}
function drawSeams(chunks){
 gl.bindVertexArray(null);gl.bindBuffer(gl.ARRAY_BUFFER,seamBuffer);gl.enableVertexAttribArray(program.position);gl.vertexAttribPointer(program.position,3,gl.FLOAT,false,0,0);gl.disableVertexAttribArray(program.uv);usePalette(null,false);
 for(const c of chunks){gl.uniform3f(program.offset,c.ox,0,c.oz);gl.uniform3f(program.color,.32,.35,.35);gl.drawArrays(gl.TRIANGLES,0,seamVertices);gl.uniform3f(program.color,.72,.70,.53);gl.drawArrays(gl.TRIANGLES,seamVertices,seamLines);gl.uniform3f(program.color,.43,.57,.33);gl.drawArrays(gl.TRIANGLES,seamVertices+seamLines,fillVertices);}
 gl.uniform3f(program.offset,0,0,0);
}
function reset(){car.x=spawn.x;car.z=spawn.z;car.angle=0;car.speed=0;car.vx=0;car.vz=0;car.roll=0;car.pitch=0;car.wheelSpin=0;car.wheelSteer=0;car.health=100;car.wrecked=false;car.bounce=0;car.bounceVelocity=0;car.damageCooldown=0;car.blocked=0;car.backing=0;car.vy=0;car.grounded=true;car.airborne=0;car.terrainPitch=0;car.terrainRoll=0;car.y=ground(car.x,car.z,0)??0;camera=ChaseCamera.reset(car);effects=DrivingEffects.create();}
function box(out,x0,y0,z0,x1,y1,z1){const p=[[x0,y0,z0],[x1,y0,z0],[x1,y1,z0],[x0,y1,z0],[x0,y0,z1],[x1,y0,z1],[x1,y1,z1],[x0,y1,z1]],ids=[0,1,2,0,2,3,4,6,5,4,7,6,0,4,5,0,5,1,3,2,6,3,6,7,0,3,7,0,7,4,1,5,6,1,6,2];for(const i of ids)out.push(p[i]);}
const carShape=[];box(carShape,-.8,.22,-1.6,.8,.85,1.6);box(carShape,-.62,.85,-.65,.62,1.35,.85);
function renderCar(xray=false, outline=false){
 gl.uniform1i(program.xray,xray?1:0);gl.uniform1i(program.outline,outline?1:0);
 const source=carGeometry?.vertices;
 const v=new Float32Array(source ? source.length : carShape.length*3);
 for(let i=0;i<v.length;i+=3){
  let x=source?source[i]:carShape[i/3][0],y=source?source[i+1]:carShape[i/3][1],z=source?source[i+2]:carShape[i/3][2];
  const part=carGeometry?.vertexParts?.[i/3];
  const damage=1-(car.health??100)/100;
  if(part?.name==='body'&&damage>0 && z>0.5){const dent=damage*Math.min(1,(z-.5)/1.5);z-=dent*.22;y-=dent*.12;}
  if(part && part.name.startsWith('Wheel_')){
   const [px,py,pz]=part.pivot;let dx=x-px,dy=y-py,dz=z-pz;
   if(damage>.65){const wobble=(damage-.65)*.35*Math.sin(camera.time*13+px),c=Math.cos(wobble),s=Math.sin(wobble),xx=dx*c-dy*s;dy=dx*s+dy*c;dx=xx;}
   const c=Math.cos(car.wheelSpin),s=Math.sin(car.wheelSpin),yy=dy*c-dz*s,zz=dy*s+dz*c;dy=yy;dz=zz;
   if(part.name.startsWith('Wheel_F')){const c=Math.cos(car.wheelSteer),s=Math.sin(car.wheelSteer),xx=dx*c+dz*s;dz=-dx*s+dz*c;dx=xx;}
   x=px+dx;y=py+dy-(car.bounce||0)*.65;z=pz+dz;
  }
  const p=DrivingPhysics.modelVertex(car,outline?x*1.15:x,outline?(y-.5)*1.15+.5:y,outline?z*1.15:z);v[i]=p[0];v[i+1]=p[1];v[i+2]=p[2];
 }
 gl.bindVertexArray(null);gl.bindBuffer(gl.ARRAY_BUFFER,carBuffer);gl.bufferData(gl.ARRAY_BUFFER,v,gl.DYNAMIC_DRAW);gl.enableVertexAttribArray(program.position);gl.vertexAttribPointer(program.position,3,gl.FLOAT,false,0,0);gl.uniform3f(program.color,.94,.27,.13);
 if(carGeometry?.uvs){gl.bindBuffer(gl.ARRAY_BUFFER,carUvBuffer);gl.enableVertexAttribArray(program.uv);gl.vertexAttribPointer(program.uv,2,gl.FLOAT,false,0,0);}else gl.disableVertexAttribArray(program.uv);
 usePalette(palettes.car,carGeometry?.uvs);
 const paint=document.querySelector('#paint').value,paintColor=paintColors[paint],paintSource=bodyPalette[activeCarId];
 gl.uniform1i(program.recolor,!!paintColor&&!!paintSource?1:0);if(paintColor&&paintSource){gl.uniform3f(program.paintSource,...paintSource);gl.uniform3f(program.paintColor,...paintColor);gl.uniform1i(program.policePaint,paint==='police'?1:0);gl.uniform1f(program.carHeight,car.y);}
 if(carGeometry){gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,carIndexBuffer);gl.drawElements(gl.TRIANGLES,carGeometry.indices.length,gl.UNSIGNED_INT,0);}else gl.drawArrays(gl.TRIANGLES,0,v.length/3);
 gl.uniform1i(program.recolor,0);
}
let carBuffer, carIndexBuffer, carUvBuffer, effectsBuffer;
// A ground shadow makes takeoff and height easier to judge. It is a simple
// prototype decal, not the original game's lighting or shadow system.
function renderGroundShadow(){
 const groundY=ground(car.x,car.z,car.y);
 if(groundY===null || groundY>car.y+.15)return;
 const height=Math.max(0,car.y-groundY),alpha=Math.max(.08,.36-height*.035);
 const footprint=car.footprint||{minX:-.8,maxX:.8,minZ:-1.6,maxZ:1.6};
 const radiusX=Math.max(.6,(footprint.maxX-footprint.minX)*.48),radiusZ=Math.max(1,(footprint.maxZ-footprint.minZ)*.45);
 const c=Math.cos(car.angle),s=Math.sin(car.angle),shape=[];
 for(let i=0;i<20;i++){
  const a=i*Math.PI*2/20,b=(i+1)*Math.PI*2/20;
  shape.push(car.x,groundY+.035,car.z);
  for(const t of [a,b]){const x=Math.cos(t)*radiusX,z=Math.sin(t)*radiusZ;shape.push(car.x+x*c+z*s,groundY+.035,car.z-x*s+z*c);}
 }
 gl.bindVertexArray(null);gl.bindBuffer(gl.ARRAY_BUFFER,effectsBuffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(shape),gl.DYNAMIC_DRAW);
 gl.enableVertexAttribArray(program.position);gl.vertexAttribPointer(program.position,3,gl.FLOAT,false,0,0);gl.disableVertexAttribArray(program.uv);
 gl.uniform1i(program.xray,0);gl.uniform1i(program.recolor,0);usePalette(null,false);gl.uniform3f(program.color,.04,.05,.04);gl.uniform1f(program.opacity,alpha);
 gl.depthMask(false);gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);gl.drawArrays(gl.TRIANGLES,0,shape.length/3);gl.disable(gl.BLEND);gl.depthMask(true);gl.uniform1f(program.opacity,1);
}
function renderEffects(){
 const marks=[],smoke=[],dust=[],engineSmoke=[],darkSmoke=[],sparks=[];
 for(const {a,b} of effects.marks){const dx=b[0]-a[0],dz=b[2]-a[2],len=Math.hypot(dx,dz);if(len<1e-4)continue;const x=-dz/len*.2,z=dx/len*.2;marks.push(a[0]+x,a[1],a[2]+z,a[0]-x,a[1],a[2]-z,b[0]+x,b[1],b[2]+z,b[0]+x,b[1],b[2]+z,a[0]-x,a[1],a[2]-z,b[0]-x,b[1],b[2]-z);}
 for(const p of effects.particles){
  const isSmoke=p.type==='smoke'||p.type==='dust'||p.type==='engineSmoke'||p.type==='darkSmoke';
  const out=p.type==='smoke'?smoke:p.type==='dust'?dust:p.type==='engineSmoke'?engineSmoke:p.type==='darkSmoke'?darkSmoke:sparks,size=isSmoke?.22+(1-p.life/p.max)*.40:.06;
  if(isSmoke){
   const v=[[0,size,0],[size,0,0],[0,0,size],[-size,0,0],[0,0,-size],[0,-size,0]],ids=[0,1,2,0,2,3,0,3,4,0,4,1,5,2,1,5,3,2,5,4,3,5,1,4];
   for(const i of ids)out.push(p.x+v[i][0],p.y+v[i][1],p.z+v[i][2]);
  }else{const mesh=[];box(mesh,p.x-size,p.y-size,p.z-size,p.x+size,p.y+size,p.z+size);for(const v of mesh)out.push(...v);}
 }
 gl.bindVertexArray(null);gl.bindBuffer(gl.ARRAY_BUFFER,effectsBuffer);gl.enableVertexAttribArray(program.position);gl.vertexAttribPointer(program.position,3,gl.FLOAT,false,0,0);gl.disableVertexAttribArray(program.uv);gl.uniform1i(program.xray,0);usePalette(null,false);gl.depthMask(false);
 gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
 for(const [v,color,opacity] of [[marks,[.12,.14,.13],.8],[smoke,[.86,.89,.87],.48],[dust,[.7,.64,.49],.55],[engineSmoke,[.48,.49,.48],.65],[darkSmoke,[.15,.16,.16],.75],[sparks,[1,.68,.08],1]]){if(!v.length)continue;gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(v),gl.DYNAMIC_DRAW);gl.uniform3f(program.color,...color);gl.uniform1f(program.opacity,opacity);gl.drawArrays(gl.TRIANGLES,0,v.length/3);}
 gl.uniform1f(program.opacity,1);gl.disable(gl.BLEND);gl.depthMask(true);
}
function renderPoliceLights(){
 if(document.querySelector('#paint').value!=='police'||!carGeometry)return;
 const roof=carGeometry.roofY, flash=Math.floor(camera.time*5)%2;
 gl.bindVertexArray(null);gl.bindBuffer(gl.ARRAY_BUFFER,effectsBuffer);gl.enableVertexAttribArray(program.position);gl.vertexAttribPointer(program.position,3,gl.FLOAT,false,0,0);gl.disableVertexAttribArray(program.uv);gl.uniform1i(program.xray,0);gl.uniform1i(program.recolor,0);usePalette(null,false);
 for(const [side,color] of [[-1,flash?[1,.08,.06]:[.38,.03,.03]],[1,flash?[.03,.16,.45]:[.08,.35,1]]]){
  const shape=[];box(shape,side*.28-.22,roof, -.32,side*.28+.22,roof+.18,.12);const vertices=[];
  for(const [x,y,z] of shape)vertices.push(...DrivingPhysics.modelVertex(car,x,y,z));
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(vertices),gl.DYNAMIC_DRAW);gl.uniform3f(program.color,...color);gl.drawArrays(gl.TRIANGLES,0,vertices.length/3);
 }
}
function frame(ms){let dt=previous?Math.min((ms-previous)/1000,.25):0;previous=ms;let w=Math.round(canvas.clientWidth*Math.min(devicePixelRatio||1,2)),h=Math.round(canvas.clientHeight*Math.min(devicePixelRatio||1,2));if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}gl.viewport(0,0,w,h);gl.clearColor(.32,.48,.39,1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT|gl.STENCIL_BUFFER_BIT);
 if(terrain){
  const state=input.state();
  if(settings.hidden&&state.item&&!itemHeld)itemNotice=1.5;
  itemHeld=state.item;itemNotice=Math.max(0,itemNotice-dt);document.querySelector('#item-message').hidden=itemNotice===0;
  const steer=(state.left?1:0)-(state.right?1:0);
  if(!settings.hidden) dt=0;
  const profile=DrivingPhysics.profiles[document.querySelector('#profile').value] || DrivingPhysics.profiles.medium;
  let remaining=dt;
  while(remaining>0){
   const step=Math.min(remaining,.025);remaining-=step;
   const previousPosition={x:car.x,z:car.z};
   const impact=DrivingPhysics.step(car,steer,step,profile,walls,state);
   const forward=car.vx*-Math.sin(car.angle)+car.vz*-Math.cos(car.angle);
   car.wheelSpin=(car.wheelSpin+forward*step/.33)%(Math.PI*2);
   car.wheelSteer+=(steer*.48-car.wheelSteer)*(1-Math.exp(-9*step));
   const landing=DrivingPhysics.verticalStep(car,step,ground,profile,previousPosition);
   ChaseCamera.update(camera,car,step,Math.max(impact,landing));DrivingEffects.update(effects,car,step,impact,carGeometry?.rearPivots,landing);
  }
  const visible=visibleChunks();
  gl.uniformMatrix4fv(program.vp,false,matrix());gl.uniform1i(program.xray,0);gl.uniform1i(program.occluder,0);gl.uniform1f(program.opacity,1);
  drawSeams(visible);drawMap(visible);renderGroundShadow();renderEffects();
  // Mark only the nearest, elevated terrain pixels in stencil. Depth testing
  // then draws the silhouette only behind real scenery, never behind road paint
  // or the road surface itself. Ordinary visible car fragments draw normally.
  gl.enable(gl.STENCIL_TEST);gl.stencilMask(0xff);gl.stencilFunc(gl.ALWAYS,1,0xff);gl.stencilOp(gl.KEEP,gl.KEEP,gl.REPLACE);
  gl.depthFunc(gl.LEQUAL);gl.depthMask(false);gl.colorMask(false,false,false,false);
  gl.uniform1i(program.occluder,1);gl.uniform1f(program.occluderFloor,car.y+.65);drawMap(visible);
  gl.uniform1i(program.occluder,0);gl.colorMask(true,true,true,true);gl.stencilMask(0);gl.stencilFunc(gl.EQUAL,1,0xff);
  gl.depthFunc(gl.GREATER);renderCar(true);
  gl.disable(gl.STENCIL_TEST);gl.stencilMask(0xff);gl.depthFunc(gl.LESS);gl.depthMask(true);renderCar(false);renderPoliceLights();
  const hp=Math.max(0,Math.round(car.health));document.querySelector('#health-fill').style.width=hp+'%';document.querySelector('#health-fill').style.background=hp<30?'#ff674a':hp<60?'#ffd45b':'#c6ff70';document.querySelector('#health-label').textContent=hp+'%';document.querySelector('#wreck-message').hidden=!car.wrecked;
  document.querySelector('#speed').textContent=Math.round(car.speed*3.6);document.querySelector('#location').textContent=`${Math.round(car.x)}, ${Math.round(car.z)}`;
 }
 requestAnimationFrame(frame);
}
window.addEventListener('keydown',e=>{
 const target=e.target,tag=target?.tagName;
 if(!settings.hidden){
  const action=target?.dataset?.bind;
  if(action && e.code && !['Tab','Escape'].includes(e.code)){
   if(Object.entries(bindings).some(([k,v])=>k!==action&&v.includes(e.code))){target.value='Already in use';return;}
   bindings[action][0]=e.code;refreshBindings();
   try{localStorage.setItem('g2-controls',JSON.stringify(Object.fromEntries(Object.keys(bindings).map(k=>[k,bindings[k][0]]))))}catch(_){}
   e.preventDefault();
  }
  return;
 }
 if(tag==='SELECT'||tag==='INPUT')return;
 const code=e.code||e.key;
 if(Object.values(bindings).some(v=>v.includes(code))){input.down(code);e.preventDefault();}
});
window.addEventListener('keyup',e=>{const code=e.code||e.key;input.up(code);if(Object.values(bindings).some(v=>v.includes(code))&&e.target?.tagName!=='SELECT')e.preventDefault();});
window.addEventListener('blur',()=>input.clear());
document.querySelectorAll('[data-key]').forEach(button=>{
 button.addEventListener('pointerdown',e=>{input.touch(e.pointerId,button.dataset.key);button.setPointerCapture(e.pointerId);e.preventDefault();});
 for(const event of ['pointerup','pointercancel','lostpointercapture'])button.addEventListener(event,e=>input.release(e.pointerId));
});
for(const action of Object.keys(bindings))document.querySelector('#bind-'+action).dataset.bind=action;
mode.addEventListener('change',updateMode);
document.querySelector('#settings-open').addEventListener('click',()=>{input.clear();settings.hidden=false;});
document.querySelector('#settings-close').addEventListener('click',()=>{input.clear();settings.hidden=true;document.querySelector('#settings-close').blur();});
document.querySelector('#bindings-reset').addEventListener('click',()=>{for(const action of Object.keys(bindings))bindings[action][0]=bindingDefaults[action][0];try{localStorage.removeItem('g2-controls')}catch(_){}refreshBindings();});
document.querySelector('#profile').addEventListener('focus',()=>input.clear());
document.querySelector('#profile').addEventListener('change',e=>e.target.blur());
document.querySelector('#map-select').addEventListener('change',async e=>{
 const value=e.target.value,id=++mapRequest;input.clear();e.target.blur();
 overlay.hidden=false;message.textContent='Loading map…';detail.textContent='Preparing experimental geometry.';
 try{const path=value==='smalltown'?'assets/smalltown.g2map':'assets/maps/'+value+'.g2map';const response=await fetch(path);if(!response.ok)throw Error('Map unavailable');const buffer=await response.arrayBuffer();if(id!==mapRequest)return;const hints=value==='Gamble'?[[10,10],[40,15]]:value==='SmallTown_B'?[[10,10],[-48,-45]]:[[-48,-45]];upload(buffer,hints);document.querySelector('#map-name').textContent=e.target.selectedOptions[0].textContent.toUpperCase();}
 catch(err){if(id===mapRequest)fail(err.message);}
});
document.querySelector('#reset').addEventListener('click',reset);document.querySelector('#mapfile').addEventListener('change',async e=>{let f=e.target.files[0];if(!f)return;++mapRequest;try{if(f.size>80*1024*1024)throw Error('File is too large.');upload(await f.arrayBuffer());document.querySelector('#map-name').textContent='CUSTOM MAP'}catch(err){fail(err.message)}e.target.value=''});
function setCar(data,parts){
 const model=parseGeometry(data);if(model.vertices.length>60000||model.indices.length>100000)throw Error('Car geometry too large');
 model.vertexParts=new Array(model.vertices.length/3);model.roofY=0;model.rearPivots=[];
 const footprint={minX:Infinity,maxX:-Infinity,minZ:Infinity,maxZ:-Infinity,height:0};
 for(let i=0;i<model.vertices.length;i+=3){const x=model.vertices[i],y=model.vertices[i+1],z=model.vertices[i+2];footprint.minX=Math.min(footprint.minX,x);footprint.maxX=Math.max(footprint.maxX,x);footprint.minZ=Math.min(footprint.minZ,z);footprint.maxZ=Math.max(footprint.maxZ,z);footprint.height=Math.max(footprint.height,y);}
 model.footprint=footprint;
 for(const part of parts){if(!Number.isInteger(part.start)||!Number.isInteger(part.count)||part.start<0||part.count<0||part.start+part.count>model.vertexParts.length||!Array.isArray(part.pivot)||part.pivot.length!==3||!part.pivot.every(Number.isFinite)||typeof part.name!=='string')throw Error('Invalid car parts');if(part.name==='Wheel_RL'||part.name==='Wheel_RR')model.rearPivots.push(part.pivot);for(let i=part.start;i<part.start+part.count;i++){model.vertexParts[i]=part;if(part.name==='body')model.roofY=Math.max(model.roofY,model.vertices[i*3+1]);}}
 gl.bindVertexArray(null);gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,carIndexBuffer);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,model.indices,gl.STATIC_DRAW);if(model.uvs){gl.bindBuffer(gl.ARRAY_BUFFER,carUvBuffer);gl.bufferData(gl.ARRAY_BUFFER,model.uvs,gl.STATIC_DRAW);}carGeometry=model;car.footprint=model.footprint;document.querySelector('#car-status').textContent='Experimental recovered car geometry';
}
async function loadCar(item){
 const id=++carRequest;
 const response=await fetch('assets/cars/'+item.file);if(!response.ok)throw Error('Car unavailable');const data=await response.arrayBuffer();
 if(id===carRequest){setCar(data,item.parts);activeCarId=item.id;if(terrain){chooseSpawn();reset();}}
}
document.querySelector('#vehicle').addEventListener('change',e=>{
 const item=roster.find(v=>v.id===e.target.value);if(!item)return;
 document.querySelector('#profile').value=item.tier;input.clear();e.target.blur();
 loadCar(item).catch(()=>{document.querySelector('#car-status').textContent='Car could not be loaded';});
});
if(!gl)fail('WebGL 2 is required. Please try a compatible browser.');else try{
 program=initGL();carBuffer=gl.createBuffer();carIndexBuffer=gl.createBuffer();carUvBuffer=gl.createBuffer();effectsBuffer=gl.createBuffer();gl.enable(gl.DEPTH_TEST);requestAnimationFrame(frame);
 loadPalette('assets/palette-city.png','map');loadPalette('assets/palette-car.png','car');
 const initialMapRequest=++mapRequest;fetch('assets/smalltown.g2map').then(r=>{if(!r.ok)throw Error('The included map could not be loaded. Refresh the page, or choose a previously saved .g2map file.');return r.arrayBuffer()}).then(data=>{if(initialMapRequest===mapRequest)upload(data)}).catch(e=>{if(initialMapRequest===mapRequest)fail(e.message)});
 // The roster and model pieces are experimental; preserve a single-car
 // fallback if an optional manifest fails to load.
 fetch('assets/cars/roster.json').then(r=>{if(!r.ok)throw Error('Roster unavailable');return r.json();}).then(list=>{
  if(!Array.isArray(list)||!list.length)throw Error('Invalid roster');
  roster=list.filter(item=>/^[A-Za-z0-9_]+$/.test(item.id)&&item.file===item.id+'.g2map'&&DrivingPhysics.profiles[item.tier]&&Array.isArray(item.parts));
  if(!roster.length)throw Error('No usable vehicles');
  const selector=document.querySelector('#vehicle');selector.textContent='';
  for(const item of roster){const option=document.createElement('option');option.value=item.id;option.textContent=item.label;selector.appendChild(option);}
  selector.value=roster[0].id;return loadCar(roster[0]);
 }).catch(()=>fetch('assets/car.g2map').then(r=>{if(!r.ok)throw Error('Car asset absent');return r.arrayBuffer()}).then(data=>setCar(data,[])).catch(()=>{}));

}catch(e){fail(e.message)}
