'use strict';
const canvas=document.querySelector('#world'), gl=canvas.getContext('webgl2',{antialias:true});
const overlay=document.querySelector('#overlay'), message=document.querySelector('#message'), detail=document.querySelector('#detail');
const keys={left:false,right:false};
let terrain=null, indexCount=0, mapVertices=null, mapIndices=null, cells=new Map(), previous=0, mapDownloadUrl=null, carGeometry=null, walls=null;
const palettes={map:null,car:null};
const car={x:-48,y:0,z:-45,angle:0,speed:0,vx:0,vz:0,roll:0,blocked:0,backing:0};
let camera=ChaseCamera.reset(car);
function fail(msg){overlay.hidden=false;message.textContent='Map not ready';detail.textContent=msg;document.querySelector('#load-help').hidden=false;}
function shader(type,source){const s=gl.createShader(type);gl.shaderSource(s,source);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));return s;}
function initGL(){
 const p=gl.createProgram();gl.attachShader(p,shader(gl.VERTEX_SHADER,`#version 300 es
 in vec3 position; in vec2 texcoord; uniform mat4 viewProjection; out vec3 worldPosition; out vec2 uv;
 void main(){worldPosition=position;uv=texcoord;gl_Position=viewProjection*vec4(position,1.0);}`));
 gl.attachShader(p,shader(gl.FRAGMENT_SHADER,`#version 300 es
 precision highp float; in vec3 worldPosition; in vec2 uv; uniform vec3 baseColor; uniform bool usePalette; uniform bool xray; uniform bool outline; uniform sampler2D palette; out vec4 color;
 void main(){if(xray){color=outline?vec4(.02,.16,.22,1.):vec4(.18,.9,1.,1.);return;}vec3 n=normalize(cross(dFdx(worldPosition),dFdy(worldPosition)));float light=.53+.47*abs(dot(n,normalize(vec3(.35,.85,.4))));vec3 albedo=usePalette?texture(palette,uv).rgb:baseColor;color=vec4(albedo*light,1.);}`));
 gl.linkProgram(p);if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p));gl.useProgram(p);return {program:p,position:gl.getAttribLocation(p,'position'),uv:gl.getAttribLocation(p,'texcoord'),vp:gl.getUniformLocation(p,'viewProjection'),color:gl.getUniformLocation(p,'baseColor'),usePalette:gl.getUniformLocation(p,'usePalette'),palette:gl.getUniformLocation(p,'palette'),xray:gl.getUniformLocation(p,'xray'),outline:gl.getUniformLocation(p,'outline')};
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
 const shake=ChaseCamera.offset(camera), target=[camera.x+shake[0],camera.y+shake[1],camera.z+shake[2]], eye=[target[0]+31,target[1]+48,target[2]+31], z=vecNorm(eye.map((x,i)=>x-target[i])), x=vecNorm(cross([0,1,0],z)), y=cross(z,x);
 const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);const view=[x[0],y[0],z[0],0,x[1],y[1],z[1],0,x[2],y[2],z[2],0,-dot(x,eye),-dot(y,eye),-dot(z,eye),1];
 const aspect=canvas.width/canvas.height, half=16*camera.zoom, l=-half*aspect,r=half*aspect,b=-half,t=half,n=.1,f=220;
 const proj=[2/(r-l),0,0,0,0,2/(t-b),0,0,0,0,-2/(f-n),0,-(r+l)/(r-l),-(t+b)/(t-b),-(f+n)/(f-n),1];
 const out=new Float32Array(16);for(let col=0;col<4;col++)for(let row=0;row<4;row++){let v=0;for(let k=0;k<4;k++)v+=proj[k*4+row]*view[col*4+k];out[col*4+row]=v;}return out;
}
function buildCells(){cells=new Map();const step=16;
 for(let i=0;i<mapIndices.length;i+=3){let a=mapIndices[i]*3,b=mapIndices[i+1]*3,c=mapIndices[i+2]*3;let x0=Math.floor(Math.min(mapVertices[a],mapVertices[b],mapVertices[c])/step),x1=Math.floor(Math.max(mapVertices[a],mapVertices[b],mapVertices[c])/step),z0=Math.floor(Math.min(mapVertices[a+2],mapVertices[b+2],mapVertices[c+2])/step),z1=Math.floor(Math.max(mapVertices[a+2],mapVertices[b+2],mapVertices[c+2])/step);if((x1-x0+1)*(z1-z0+1)>256)continue;for(let x=x0;x<=x1;x++)for(let z=z0;z<=z1;z++){let key=x+','+z;if(!cells.has(key))cells.set(key,[]);cells.get(key).push(i)}}
}
function ground(x,z,reference){let list=cells.get(Math.floor(x/16)+','+Math.floor(z/16));if(!list)return null;let best=null,dist=Infinity;
 for(let j=0;j<list.length;j++){let i=list[j],a=mapIndices[i]*3,b=mapIndices[i+1]*3,c=mapIndices[i+2]*3;let ax=mapVertices[a],az=mapVertices[a+2],bx=mapVertices[b],bz=mapVertices[b+2],cx=mapVertices[c],cz=mapVertices[c+2];let d=(bz-cz)*(ax-cx)+(cx-bx)*(az-cz);if(Math.abs(d)<1e-7)continue;let u=((bz-cz)*(x-cx)+(cx-bx)*(z-cz))/d,v=((cz-az)*(x-cx)+(ax-cx)*(z-cz))/d;if(u<0||v<0||u+v>1)continue;let h=u*mapVertices[a+1]+v*mapVertices[b+1]+(1-u-v)*mapVertices[c+1],distance=Math.abs(h-reference);if(distance<dist){best=h;dist=distance;}}
 return best;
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
 let ib=gl.createBuffer();gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,ib);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,indices,gl.STATIC_DRAW);if(terrain){gl.deleteVertexArray(terrain.vao);gl.deleteBuffer(terrain.vb);gl.deleteBuffer(terrain.ib);if(terrain.uvb)gl.deleteBuffer(terrain.uvb)}terrain={vao,vb,ib,uvb};indexCount=m;mapVertices=vertices;mapIndices=indices;buildCells();walls=DrivingPhysics.createWalls(vertices,indices);reset();
 if(mapDownloadUrl) URL.revokeObjectURL(mapDownloadUrl);
 mapDownloadUrl=URL.createObjectURL(new Blob([buffer],{type:'application/octet-stream'}));
 const save=document.querySelector('#save-map');save.href=mapDownloadUrl;save.hidden=false;overlay.hidden=true;
}
function reset(){car.x=-48;car.z=-45;car.angle=0;car.speed=0;car.vx=0;car.vz=0;car.roll=0;car.blocked=0;car.backing=0;car.y=ground(car.x,car.z,0)??0;camera=ChaseCamera.reset(car);}
function box(out,x0,y0,z0,x1,y1,z1){const p=[[x0,y0,z0],[x1,y0,z0],[x1,y1,z0],[x0,y1,z0],[x0,y0,z1],[x1,y0,z1],[x1,y1,z1],[x0,y1,z1]],ids=[0,1,2,0,2,3,4,6,5,4,7,6,0,4,5,0,5,1,3,2,6,3,6,7,0,3,7,0,7,4,1,5,6,1,6,2];for(const i of ids)out.push(p[i]);}
const carShape=[];box(carShape,-.8,.22,-1.6,.8,.85,1.6);box(carShape,-.62,.85,-.65,.62,1.35,.85);
function renderCar(xray=false, outline=false){
 gl.uniform1i(program.xray,xray?1:0);gl.uniform1i(program.outline,outline?1:0);
 const source=carGeometry?.vertices;
 const v=new Float32Array(source ? source.length : carShape.length*3);
 for(let i=0;i<v.length;i+=3){const x=source?source[i]:carShape[i/3][0],y=source?source[i+1]:carShape[i/3][1],z=source?source[i+2]:carShape[i/3][2];const p=DrivingPhysics.modelVertex(car,outline?x*1.15:x,outline?(y-.5)*1.15+.5:y,outline?z*1.15:z);v[i]=p[0];v[i+1]=p[1];v[i+2]=p[2];}
 gl.bindVertexArray(null);gl.bindBuffer(gl.ARRAY_BUFFER,carBuffer);gl.bufferData(gl.ARRAY_BUFFER,v,gl.DYNAMIC_DRAW);gl.enableVertexAttribArray(program.position);gl.vertexAttribPointer(program.position,3,gl.FLOAT,false,0,0);gl.uniform3f(program.color,.94,.27,.13);
 if(carGeometry?.uvs){gl.bindBuffer(gl.ARRAY_BUFFER,carUvBuffer);gl.enableVertexAttribArray(program.uv);gl.vertexAttribPointer(program.uv,2,gl.FLOAT,false,0,0);}else gl.disableVertexAttribArray(program.uv);
 usePalette(palettes.car,carGeometry?.uvs);
 if(carGeometry){gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,carIndexBuffer);gl.drawElements(gl.TRIANGLES,carGeometry.indices.length,gl.UNSIGNED_INT,0);}else gl.drawArrays(gl.TRIANGLES,0,v.length/3);
}
let carBuffer, carIndexBuffer, carUvBuffer;
function frame(ms){let dt=previous?Math.min((ms-previous)/1000,.05):0;previous=ms;let w=Math.round(canvas.clientWidth*Math.min(devicePixelRatio||1,2)),h=Math.round(canvas.clientHeight*Math.min(devicePixelRatio||1,2));if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}gl.viewport(0,0,w,h);gl.clearColor(.32,.48,.39,1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
 if(terrain){
  const steer=(keys.left?1:0)-(keys.right?1:0);
  const profile=DrivingPhysics.profiles[document.querySelector('#profile').value] || DrivingPhysics.profiles.medium;
  const impact=DrivingPhysics.step(car,steer,dt,profile,walls);
  const y=ground(car.x,car.z,car.y);if(y!==null&&Math.abs(y-car.y)<3)car.y=y;
  ChaseCamera.update(camera,car,dt,impact);
  gl.uniformMatrix4fv(program.vp,false,matrix());gl.bindVertexArray(terrain.vao);gl.uniform3f(program.color,.66,.73,.52);gl.uniform1i(program.xray,0);usePalette(palettes.map,terrain.uvb);gl.drawElements(gl.TRIANGLES,indexCount,gl.UNSIGNED_INT,0);
  // Draw only fragments behind the terrain first, without changing depth. The
  // normal pass then covers exposed fragments with the textured car.
  gl.depthFunc(gl.GREATER);gl.depthMask(false);renderCar(true,true);renderCar(true);
  gl.depthFunc(gl.LESS);gl.depthMask(true);renderCar(false);
  document.querySelector('#speed').textContent=Math.round(car.speed*3.6);document.querySelector('#location').textContent=`${Math.round(car.x)}, ${Math.round(car.z)}`;
 }
 requestAnimationFrame(frame);
}
const keyMap={a:'left',ArrowLeft:'left',d:'right',ArrowRight:'right'};
window.addEventListener('keydown',e=>{if(e.target?.tagName==='SELECT')return;let k=keyMap[e.key]||keyMap[e.key.toLowerCase()];if(k){keys[k]=true;e.preventDefault()}});window.addEventListener('keyup',e=>{let k=keyMap[e.key]||keyMap[e.key.toLowerCase()];if(k){keys[k]=false;if(e.target?.tagName!=='SELECT')e.preventDefault()}});window.addEventListener('blur',()=>Object.keys(keys).forEach(k=>keys[k]=false));
document.querySelector('#profile').addEventListener('focus',()=>Object.keys(keys).forEach(k=>keys[k]=false));
document.querySelectorAll('[data-key]').forEach(button=>{button.addEventListener('pointerdown',e=>{keys[button.dataset.key]=true;button.setPointerCapture(e.pointerId);e.preventDefault()});for(const event of ['pointerup','pointercancel','lostpointercapture'])button.addEventListener(event,()=>keys[button.dataset.key]=false)});
document.querySelector('#reset').addEventListener('click',reset);document.querySelector('#mapfile').addEventListener('change',async e=>{let f=e.target.files[0];if(!f)return;try{if(f.size>80*1024*1024)throw Error('File is too large.');upload(await f.arrayBuffer())}catch(err){fail(err.message)}e.target.value=''});
if(!gl)fail('WebGL 2 is required. Please try a compatible browser.');else try{
 program=initGL();carBuffer=gl.createBuffer();carIndexBuffer=gl.createBuffer();carUvBuffer=gl.createBuffer();gl.enable(gl.DEPTH_TEST);requestAnimationFrame(frame);
 loadPalette('assets/palette-city.png','map');loadPalette('assets/palette-car.png','car');
 fetch('assets/smalltown.g2map').then(r=>{if(!r.ok)throw Error('The included map could not be loaded. Refresh the page, or choose a previously saved .g2map file.');return r.arrayBuffer()}).then(upload).catch(e=>fail(e.message));
 // The included car is optional; the box car remains if it cannot be loaded.
 fetch('assets/car.g2map').then(r=>{if(!r.ok)throw Error('Car asset absent');return r.arrayBuffer()}).then(data=>{const model=parseGeometry(data);if(model.vertices.length>60000||model.indices.length>100000)throw Error('Car geometry too large');gl.bindVertexArray(null);gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,carIndexBuffer);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,model.indices,gl.STATIC_DRAW);if(model.uvs){gl.bindBuffer(gl.ARRAY_BUFFER,carUvBuffer);gl.bufferData(gl.ARRAY_BUFFER,model.uvs,gl.STATIC_DRAW);}carGeometry=model;document.querySelector('#car-status').textContent='Experimental recovered car geometry';}).catch(()=>{});
}catch(e){fail(e.message)}
