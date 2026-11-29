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
let terrain=null, indexCount=0, mapVertices=null, mapIndices=null, cells=new Map(), previous=0, mapDownloadUrl=null, carGeometry=null, walls=null, chunkGrid=null, seamBuffer=null, seamVertices=0;
const palettes={map:null,car:null};
const car={x:-48,y:0,z:-45,angle:0,speed:0,vx:0,vz:0,roll:0,pitch:0,wheelSpin:0,wheelSteer:0,blocked:0,backing:0};
let camera=ChaseCamera.reset(car), roster=[], carRequest=0, itemHeld=false, itemNotice=0, effects=DrivingEffects.create();
function fail(msg){overlay.hidden=false;message.textContent='Map not ready';detail.textContent=msg;document.querySelector('#load-help').hidden=false;}
function shader(type,source){const s=gl.createShader(type);gl.shaderSource(s,source);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));return s;}
function initGL(){
 const p=gl.createProgram();gl.attachShader(p,shader(gl.VERTEX_SHADER,`#version 300 es
 in vec3 position; in vec2 texcoord; uniform mat4 viewProjection; uniform vec3 worldOffset; out vec3 worldPosition; out vec2 uv;
 void main(){worldPosition=position+worldOffset;uv=texcoord;gl_Position=viewProjection*vec4(worldPosition,1.0);}`));
 gl.attachShader(p,shader(gl.FRAGMENT_SHADER,`#version 300 es
 precision highp float; in vec3 worldPosition; in vec2 uv; uniform vec3 baseColor; uniform bool usePalette; uniform bool xray; uniform bool outline; uniform bool occluderPass; uniform float occluderFloor; uniform float opacity; uniform sampler2D palette; out vec4 color;
 void main(){if(occluderPass && worldPosition.y < occluderFloor)discard;if(xray){color=outline?vec4(.02,.16,.22,1.):vec4(.18,.9,1.,1.);return;}vec3 n=normalize(cross(dFdx(worldPosition),dFdy(worldPosition)));float light=.53+.47*abs(dot(n,normalize(vec3(.35,.85,.4))));vec3 albedo=usePalette?texture(palette,uv).rgb:baseColor;color=vec4(albedo*light,opacity);}`));
 gl.linkProgram(p);if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p));gl.useProgram(p);return {program:p,position:gl.getAttribLocation(p,'position'),uv:gl.getAttribLocation(p,'texcoord'),vp:gl.getUniformLocation(p,'viewProjection'),color:gl.getUniformLocation(p,'baseColor'),usePalette:gl.getUniformLocation(p,'usePalette'),palette:gl.getUniformLocation(p,'palette'),xray:gl.getUniformLocation(p,'xray'),outline:gl.getUniformLocation(p,'outline'),offset:gl.getUniformLocation(p,'worldOffset'),occluder:gl.getUniformLocation(p,'occluderPass'),occluderFloor:gl.getUniformLocation(p,'occluderFloor'),opacity:gl.getUniformLocation(p,'opacity')};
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
 const shake=ChaseCamera.offset(camera), target=[camera.x+shake[0],camera.y+shake[1],camera.z+shake[2]], eye=[target[0],target[1]+29.5*camera.zoom,target[2]+20.65*camera.zoom], z=vecNorm(eye.map((x,i)=>x-target[i])), x=vecNorm(cross([0,1,0],z)), y=cross(z,x);
 const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);const view=[x[0],y[0],z[0],0,x[1],y[1],z[1],0,x[2],y[2],z[2],0,-dot(x,eye),-dot(y,eye),-dot(z,eye),1];
 const aspect=canvas.width/canvas.height, n=.1, f=500, focal=1/Math.tan(40*Math.PI/360);
 const proj=[focal/aspect,0,0,0,0,focal,0,0,0,0,(f+n)/(n-f),-1,0,0,2*f*n/(n-f),0];
 const out=new Float32Array(16);for(let col=0;col<4;col++)for(let row=0;row<4;row++){let v=0;for(let k=0;k<4;k++)v+=proj[k*4+row]*view[col*4+k];out[col*4+row]=v;}return out;
}
function buildCells(){cells=new Map();const step=16;
 for(let i=0;i<mapIndices.length;i+=3){let a=mapIndices[i]*3,b=mapIndices[i+1]*3,c=mapIndices[i+2]*3;let x0=Math.floor(Math.min(mapVertices[a],mapVertices[b],mapVertices[c])/step),x1=Math.floor(Math.max(mapVertices[a],mapVertices[b],mapVertices[c])/step),z0=Math.floor(Math.min(mapVertices[a+2],mapVertices[b+2],mapVertices[c+2])/step),z1=Math.floor(Math.max(mapVertices[a+2],mapVertices[b+2],mapVertices[c+2])/step);if((x1-x0+1)*(z1-z0+1)>256)continue;for(let x=x0;x<=x1;x++)for(let z=z0;z<=z1;z++){let key=x+','+z;if(!cells.has(key))cells.set(key,[]);cells.get(key).push(i)}}
}
function groundLocal(x,z,reference){let list=cells.get(Math.floor(x/16)+','+Math.floor(z/16));if(!list)return null;let best=null,dist=Infinity;
 for(let j=0;j<list.length;j++){let i=list[j],a=mapIndices[i]*3,b=mapIndices[i+1]*3,c=mapIndices[i+2]*3;let ax=mapVertices[a],az=mapVertices[a+2],bx=mapVertices[b],bz=mapVertices[b+2],cx=mapVertices[c],cz=mapVertices[c+2];let d=(bz-cz)*(ax-cx)+(cx-bx)*(az-cz);if(Math.abs(d)<1e-7)continue;let u=((bz-cz)*(x-cx)+(cx-bx)*(z-cz))/d,v=((cz-az)*(x-cx)+(ax-cx)*(z-cz))/d;if(u<0||v<0||u+v>1)continue;let h=u*mapVertices[a+1]+v*mapVertices[b+1]+(1-u-v)*mapVertices[c+1],distance=Math.abs(h-reference);if(distance<dist){best=h;dist=distance;}}
 return best;
}
function ground(x,z,reference){
 if(!chunkGrid)return groundLocal(x,z,reference);
 let best=null,dist=Infinity;
 for(const tile of ChunkGrid.candidates(chunkGrid,x,z)){const h=groundLocal(x-tile.ox,z-tile.oz,reference);if(h!==null&&Math.abs(h-reference)<dist){best=h;dist=Math.abs(h-reference);}}
 // The connector asphalt between recovered chunks is flat at zero height.
 return best===null?0:best;
}
function parseGeometry(buffer){
 if(buffer.byteLength<12||buffer.byteLength>80*1024*1024)throw Error('Geometry file size is invalid.');const d=new DataView(buffer);const magic=d.getUint32(0,true), hasUv=magic===0x324d3247;if(magic!==0x504d3247&&!hasUv)throw Error('Not a G2 geometry file.');let n=d.getUint32(4,true),m=d.getUint32(8,true),indexOffset=12+n*(hasUv?20:12);if(!n||n>2000000||!m||m>6000000||m%3||indexOffset+m*4!==buffer.byteLength)throw Error('Geometry is invalid.');
 let vertices=new Float32Array(n*3),indices=new Uint32Array(m),uvs=hasUv?new Float32Array(n*2):null;for(let i=0;i<vertices.length;i++){vertices[i]=d.getFloat32(12+i*4,true);if(!Number.isFinite(vertices[i])||Math.abs(vertices[i])>1e7)throw Error('Geometry coordinates are invalid.');}if(uvs)for(let i=0;i<uvs.length;i++){uvs[i]=d.getFloat32(12+n*12+i*4,true);if(!Number.isFinite(uvs[i])||Math.abs(uvs[i])>1e7)throw Error('Texture coordinates are invalid.');}for(let i=0;i<m;i++){indices[i]=d.getUint32(indexOffset+i*4,true);if(indices[i]>=n)throw Error('Geometry index is invalid.');}
 return {vertices,indices,uvs};
}
function upload(buffer){
 const {vertices,indices,uvs}=parseGeometry(buffer), m=indices.length;
 let vao=gl.createVertexArray();gl.bindVertexArray(vao);let vb=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,vb);gl.bufferData(gl.ARRAY_BUFFER,vertices,gl.STATIC_DRAW);gl.enableVertexAttribArray(program.position);gl.vertexAttribPointer(program.position,3,gl.FLOAT,false,0,0);
 let uvb=null;if(uvs){uvb=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,uvb);gl.bufferData(gl.ARRAY_BUFFER,uvs,gl.STATIC_DRAW);gl.enableVertexAttribArray(program.uv);gl.vertexAttribPointer(program.uv,2,gl.FLOAT,false,0,0);}else gl.disableVertexAttribArray(program.uv);
 let ib=gl.createBuffer();gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,ib);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,indices,gl.STATIC_DRAW);if(terrain){gl.deleteVertexArray(terrain.vao);gl.deleteBuffer(terrain.vb);gl.deleteBuffer(terrain.ib);if(terrain.uvb)gl.deleteBuffer(terrain.uvb)}terrain={vao,vb,ib,uvb};indexCount=m;mapVertices=vertices;mapIndices=indices;buildCells();chunkGrid=ChunkGrid.create(vertices);walls={base:DrivingPhysics.createWalls(vertices,indices),grid:chunkGrid,gridApi:ChunkGrid};buildSeams();reset();
 if(mapDownloadUrl) URL.revokeObjectURL(mapDownloadUrl);
 mapDownloadUrl=URL.createObjectURL(new Blob([buffer],{type:'application/octet-stream'}));
 const save=document.querySelector('#save-map');save.href=mapDownloadUrl;save.hidden=false;overlay.hidden=true;
}
function buildSeams(){
 const g=chunkGrid, floor=[], lines=[];
 function quad(out,x0,z0,x1,z1,y){out.push(x0,y,z0,x1,y,z0,x1,y,z1,x0,y,z0,x1,y,z1,x0,y,z1);}
 quad(floor,g.minX,g.minZ,g.minX+g.width,g.minZ+g.depth,-.12);
 // Dashed center lines on the two connector streets; the base is a single
 // continuous surface beneath both recovered terrain and the seam.
 const x=g.maxX+ChunkGrid.SEAM/2,z=g.maxZ+ChunkGrid.SEAM/2;
 for(let p=g.minZ;p<g.minZ+g.depth;p+=9)quad(lines,x-.12,p,x+.12,Math.min(p+4,g.minZ+g.depth),-.10);
 for(let p=g.minX;p<g.minX+g.width;p+=9)quad(lines,p,z-.12,Math.min(p+4,g.minX+g.width),z+.12,-.10);
 if(seamBuffer)gl.deleteBuffer(seamBuffer);seamBuffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,seamBuffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([...floor,...lines]),gl.STATIC_DRAW);seamVertices=floor.length/3;seamLines=lines.length/3;
}
let seamLines=0;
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
 for(const c of chunks){gl.uniform3f(program.offset,c.ox,0,c.oz);gl.uniform3f(program.color,.32,.35,.35);gl.drawArrays(gl.TRIANGLES,0,seamVertices);gl.uniform3f(program.color,.72,.70,.53);gl.drawArrays(gl.TRIANGLES,seamVertices,seamLines);}
 gl.uniform3f(program.offset,0,0,0);
}
function reset(){car.x=-48;car.z=-45;car.angle=0;car.speed=0;car.vx=0;car.vz=0;car.roll=0;car.pitch=0;car.wheelSpin=0;car.wheelSteer=0;car.blocked=0;car.backing=0;car.y=ground(car.x,car.z,0)??0;camera=ChaseCamera.reset(car);effects=DrivingEffects.create();}
function box(out,x0,y0,z0,x1,y1,z1){const p=[[x0,y0,z0],[x1,y0,z0],[x1,y1,z0],[x0,y1,z0],[x0,y0,z1],[x1,y0,z1],[x1,y1,z1],[x0,y1,z1]],ids=[0,1,2,0,2,3,4,6,5,4,7,6,0,4,5,0,5,1,3,2,6,3,6,7,0,3,7,0,7,4,1,5,6,1,6,2];for(const i of ids)out.push(p[i]);}
const carShape=[];box(carShape,-.8,.22,-1.6,.8,.85,1.6);box(carShape,-.62,.85,-.65,.62,1.35,.85);
function renderCar(xray=false, outline=false){
 gl.uniform1i(program.xray,xray?1:0);gl.uniform1i(program.outline,outline?1:0);
 const source=carGeometry?.vertices;
 const v=new Float32Array(source ? source.length : carShape.length*3);
 for(let i=0;i<v.length;i+=3){
  let x=source?source[i]:carShape[i/3][0],y=source?source[i+1]:carShape[i/3][1],z=source?source[i+2]:carShape[i/3][2];
  const part=carGeometry?.vertexParts?.[i/3];
  if(part && part.name.startsWith('Wheel_')){
   const [px,py,pz]=part.pivot;let dx=x-px,dy=y-py,dz=z-pz;
   const c=Math.cos(car.wheelSpin),s=Math.sin(car.wheelSpin),yy=dy*c-dz*s,zz=dy*s+dz*c;dy=yy;dz=zz;
   if(part.name.startsWith('Wheel_F')){const c=Math.cos(car.wheelSteer),s=Math.sin(car.wheelSteer),xx=dx*c+dz*s;dz=-dx*s+dz*c;dx=xx;}
   x=px+dx;y=py+dy;z=pz+dz;
  }
  const p=DrivingPhysics.modelVertex(car,outline?x*1.15:x,outline?(y-.5)*1.15+.5:y,outline?z*1.15:z);v[i]=p[0];v[i+1]=p[1];v[i+2]=p[2];
 }
 gl.bindVertexArray(null);gl.bindBuffer(gl.ARRAY_BUFFER,carBuffer);gl.bufferData(gl.ARRAY_BUFFER,v,gl.DYNAMIC_DRAW);gl.enableVertexAttribArray(program.position);gl.vertexAttribPointer(program.position,3,gl.FLOAT,false,0,0);gl.uniform3f(program.color,.94,.27,.13);
 if(carGeometry?.uvs){gl.bindBuffer(gl.ARRAY_BUFFER,carUvBuffer);gl.enableVertexAttribArray(program.uv);gl.vertexAttribPointer(program.uv,2,gl.FLOAT,false,0,0);}else gl.disableVertexAttribArray(program.uv);
 usePalette(palettes.car,carGeometry?.uvs);
 if(carGeometry){gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,carIndexBuffer);gl.drawElements(gl.TRIANGLES,carGeometry.indices.length,gl.UNSIGNED_INT,0);}else gl.drawArrays(gl.TRIANGLES,0,v.length/3);
}
let carBuffer, carIndexBuffer, carUvBuffer, effectsBuffer;
function renderEffects(){
 const marks=[],smoke=[],sparks=[];
 for(const {a,b} of effects.marks){const dx=b[0]-a[0],dz=b[2]-a[2],len=Math.hypot(dx,dz);if(len<1e-4)continue;const x=-dz/len*.2,z=dx/len*.2;marks.push(a[0]+x,a[1],a[2]+z,a[0]-x,a[1],a[2]-z,b[0]+x,b[1],b[2]+z,b[0]+x,b[1],b[2]+z,a[0]-x,a[1],a[2]-z,b[0]-x,b[1],b[2]-z);}
 for(const p of effects.particles){
  const out=p.type==='smoke'?smoke:sparks,size=p.type==='smoke'?.22+(1-p.life/p.max)*.40:.06;
  if(p.type==='smoke'){
   const v=[[0,size,0],[size,0,0],[0,0,size],[-size,0,0],[0,0,-size],[0,-size,0]],ids=[0,1,2,0,2,3,0,3,4,0,4,1,5,2,1,5,3,2,5,4,3,5,1,4];
   for(const i of ids)out.push(p.x+v[i][0],p.y+v[i][1],p.z+v[i][2]);
  }else{const mesh=[];box(mesh,p.x-size,p.y-size,p.z-size,p.x+size,p.y+size,p.z+size);for(const v of mesh)out.push(...v);}
 }
 gl.bindVertexArray(null);gl.bindBuffer(gl.ARRAY_BUFFER,effectsBuffer);gl.enableVertexAttribArray(program.position);gl.vertexAttribPointer(program.position,3,gl.FLOAT,false,0,0);gl.disableVertexAttribArray(program.uv);gl.uniform1i(program.xray,0);usePalette(null,false);gl.depthMask(false);
 gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
 for(const [v,color,opacity] of [[marks,[.12,.14,.13],.8],[smoke,[.86,.89,.87],.48],[sparks,[1,.68,.08],1]]){if(!v.length)continue;gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(v),gl.DYNAMIC_DRAW);gl.uniform3f(program.color,...color);gl.uniform1f(program.opacity,opacity);gl.drawArrays(gl.TRIANGLES,0,v.length/3);}
 gl.uniform1f(program.opacity,1);gl.disable(gl.BLEND);gl.depthMask(true);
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
   const step=Math.min(remaining,.05);remaining-=step;
   const impact=DrivingPhysics.step(car,steer,step,profile,walls,state);
   const forward=car.vx*-Math.sin(car.angle)+car.vz*-Math.cos(car.angle);
   car.wheelSpin=(car.wheelSpin+forward*step/.33)%(Math.PI*2);
   car.wheelSteer+=(steer*.48-car.wheelSteer)*(1-Math.exp(-9*step));
   const y=ground(car.x,car.z,car.y);if(y!==null&&Math.abs(y-car.y)<3)car.y=y;
   ChaseCamera.update(camera,car,step,impact);DrivingEffects.update(effects,car,step,impact);
  }
  const visible=visibleChunks();
  gl.uniformMatrix4fv(program.vp,false,matrix());gl.uniform1i(program.xray,0);gl.uniform1i(program.occluder,0);gl.uniform1f(program.opacity,1);
  drawSeams(visible);drawMap(visible);renderEffects();
  // Mark only the nearest, elevated terrain pixels in stencil. Depth testing
  // then draws the silhouette only behind real scenery, never behind road paint
  // or the road surface itself. Ordinary visible car fragments draw normally.
  gl.enable(gl.STENCIL_TEST);gl.stencilMask(0xff);gl.stencilFunc(gl.ALWAYS,1,0xff);gl.stencilOp(gl.KEEP,gl.KEEP,gl.REPLACE);
  gl.depthFunc(gl.LEQUAL);gl.depthMask(false);gl.colorMask(false,false,false,false);
  gl.uniform1i(program.occluder,1);gl.uniform1f(program.occluderFloor,car.y+.65);drawMap(visible);
  gl.uniform1i(program.occluder,0);gl.colorMask(true,true,true,true);gl.stencilMask(0);gl.stencilFunc(gl.EQUAL,1,0xff);
  gl.depthFunc(gl.GREATER);renderCar(true);
  gl.disable(gl.STENCIL_TEST);gl.stencilMask(0xff);gl.depthFunc(gl.LESS);gl.depthMask(true);renderCar(false);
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
document.querySelector('#reset').addEventListener('click',reset);document.querySelector('#mapfile').addEventListener('change',async e=>{let f=e.target.files[0];if(!f)return;try{if(f.size>80*1024*1024)throw Error('File is too large.');upload(await f.arrayBuffer())}catch(err){fail(err.message)}e.target.value=''});
function setCar(data,parts){
 const model=parseGeometry(data);if(model.vertices.length>60000||model.indices.length>100000)throw Error('Car geometry too large');
 model.vertexParts=new Array(model.vertices.length/3);
 for(const part of parts){if(!Number.isInteger(part.start)||!Number.isInteger(part.count)||part.start<0||part.count<0||part.start+part.count>model.vertexParts.length||!Array.isArray(part.pivot)||part.pivot.length!==3||!part.pivot.every(Number.isFinite)||typeof part.name!=='string')throw Error('Invalid car parts');for(let i=part.start;i<part.start+part.count;i++)model.vertexParts[i]=part;}
 gl.bindVertexArray(null);gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,carIndexBuffer);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,model.indices,gl.STATIC_DRAW);if(model.uvs){gl.bindBuffer(gl.ARRAY_BUFFER,carUvBuffer);gl.bufferData(gl.ARRAY_BUFFER,model.uvs,gl.STATIC_DRAW);}carGeometry=model;document.querySelector('#car-status').textContent='Experimental recovered car geometry';
}
async function loadCar(item){
 const id=++carRequest;
 const response=await fetch('assets/cars/'+item.file);if(!response.ok)throw Error('Car unavailable');const data=await response.arrayBuffer();
 if(id===carRequest)setCar(data,item.parts);
}
document.querySelector('#vehicle').addEventListener('change',e=>{
 const item=roster.find(v=>v.id===e.target.value);if(!item)return;
 document.querySelector('#profile').value=item.tier;input.clear();e.target.blur();
 loadCar(item).catch(()=>{document.querySelector('#car-status').textContent='Car could not be loaded';});
});
if(!gl)fail('WebGL 2 is required. Please try a compatible browser.');else try{
 program=initGL();carBuffer=gl.createBuffer();carIndexBuffer=gl.createBuffer();carUvBuffer=gl.createBuffer();effectsBuffer=gl.createBuffer();gl.enable(gl.DEPTH_TEST);requestAnimationFrame(frame);
 loadPalette('assets/palette-city.png','map');loadPalette('assets/palette-car.png','car');
 fetch('assets/smalltown.g2map').then(r=>{if(!r.ok)throw Error('The included map could not be loaded. Refresh the page, or choose a previously saved .g2map file.');return r.arrayBuffer()}).then(upload).catch(e=>fail(e.message));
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
