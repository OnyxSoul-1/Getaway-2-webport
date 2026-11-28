'use strict';
const canvas=document.querySelector('#world'), gl=canvas.getContext('webgl2',{antialias:true});
const overlay=document.querySelector('#overlay'), message=document.querySelector('#message'), detail=document.querySelector('#detail');
const keys={forward:false,reverse:false,left:false,right:false};
let terrain=null, indexCount=0, mapVertices=null, mapIndices=null, cells=new Map(), previous=0, mapDownloadUrl=null, carGeometry=null;
const car={x:-32,y:0,z:-32,angle:0,speed:0};
function fail(msg){overlay.hidden=false;message.textContent='Map not ready';detail.textContent=msg;document.querySelector('#load-help').hidden=false;}
function shader(type,source){const s=gl.createShader(type);gl.shaderSource(s,source);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));return s;}
function initGL(){
 const p=gl.createProgram();gl.attachShader(p,shader(gl.VERTEX_SHADER,`#version 300 es
 in vec3 position; uniform mat4 viewProjection; out vec3 worldPosition;
 void main(){worldPosition=position; gl_Position=viewProjection*vec4(position,1.0);}`));
 gl.attachShader(p,shader(gl.FRAGMENT_SHADER,`#version 300 es
 precision highp float; in vec3 worldPosition; uniform vec3 baseColor; out vec4 color;
 void main(){vec3 n=normalize(cross(dFdx(worldPosition),dFdy(worldPosition)));float light=.53+.47*abs(dot(n,normalize(vec3(.35,.85,.4))));color=vec4(baseColor*light,1.);}`));
 gl.linkProgram(p);if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p));gl.useProgram(p);return {program:p,position:gl.getAttribLocation(p,'position'),vp:gl.getUniformLocation(p,'viewProjection'),color:gl.getUniformLocation(p,'baseColor')};
}
let program;
function vecNorm(a){const l=Math.hypot(...a)||1;return a.map(x=>x/l)}
function cross(a,b){return [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]}
function matrix(){
 const target=[car.x,car.y,car.z], eye=[car.x+27,car.y+42,car.z+36], z=vecNorm(eye.map((x,i)=>x-target[i])), x=vecNorm(cross([0,1,0],z)), y=cross(z,x);
 const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);const view=[x[0],y[0],z[0],0,x[1],y[1],z[1],0,x[2],y[2],z[2],0,-dot(x,eye),-dot(y,eye),-dot(z,eye),1];
 const aspect=canvas.width/canvas.height, half=25, l=-half*aspect,r=half*aspect,b=-half,t=half,n=.1,f=220;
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
 if(buffer.byteLength<12||buffer.byteLength>80*1024*1024)throw Error('Geometry file size is invalid.');const d=new DataView(buffer);if(d.getUint32(0,true)!==0x504d3247)throw Error('Not a G2 geometry file.');let n=d.getUint32(4,true),m=d.getUint32(8,true);if(!n||n>2000000||!m||m>6000000||m%3||12+n*12+m*4!==buffer.byteLength)throw Error('Geometry is invalid.');
 let vertices=new Float32Array(n*3),indices=new Uint32Array(m);for(let i=0;i<vertices.length;i++){vertices[i]=d.getFloat32(12+i*4,true);if(!Number.isFinite(vertices[i])||Math.abs(vertices[i])>1e7)throw Error('Geometry coordinates are invalid.');}for(let i=0;i<m;i++){indices[i]=d.getUint32(12+n*12+i*4,true);if(indices[i]>=n)throw Error('Geometry index is invalid.');}
 return {vertices,indices};
}
function upload(buffer){
 const {vertices,indices}=parseGeometry(buffer), m=indices.length;
 let vao=gl.createVertexArray();gl.bindVertexArray(vao);let vb=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,vb);gl.bufferData(gl.ARRAY_BUFFER,vertices,gl.STATIC_DRAW);gl.enableVertexAttribArray(program.position);gl.vertexAttribPointer(program.position,3,gl.FLOAT,false,0,0);let ib=gl.createBuffer();gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,ib);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,indices,gl.STATIC_DRAW);if(terrain){gl.deleteVertexArray(terrain.vao);gl.deleteBuffer(terrain.vb);gl.deleteBuffer(terrain.ib)}terrain={vao,vb,ib};indexCount=m;mapVertices=vertices;mapIndices=indices;buildCells();reset();
 if(mapDownloadUrl) URL.revokeObjectURL(mapDownloadUrl);
 mapDownloadUrl=URL.createObjectURL(new Blob([buffer],{type:'application/octet-stream'}));
 const save=document.querySelector('#save-map');save.href=mapDownloadUrl;save.hidden=false;overlay.hidden=true;
}
function reset(){car.x=-32;car.z=-32;car.angle=0;car.speed=0;car.y=ground(car.x,car.z,0)??0;}
function box(out,x0,y0,z0,x1,y1,z1){const p=[[x0,y0,z0],[x1,y0,z0],[x1,y1,z0],[x0,y1,z0],[x0,y0,z1],[x1,y0,z1],[x1,y1,z1],[x0,y1,z1]],ids=[0,1,2,0,2,3,4,6,5,4,7,6,0,4,5,0,5,1,3,2,6,3,6,7,0,3,7,0,7,4,1,5,6,1,6,2];for(const i of ids)out.push(p[i]);}
const carShape=[];box(carShape,-.8,.22,-1.6,.8,.85,1.6);box(carShape,-.62,.85,-.65,.62,1.35,.85);
function renderCar(){
 const c=Math.cos(car.angle),s=Math.sin(car.angle),source=carGeometry?.vertices;
 const v=new Float32Array(source ? source.length : carShape.length*3);
 for(let i=0;i<v.length;i+=3){const x=source?source[i]:carShape[i/3][0],y=source?source[i+1]:carShape[i/3][1],z=source?source[i+2]:carShape[i/3][2];v[i]=car.x+x*c+z*s;v[i+1]=car.y+y;v[i+2]=car.z-x*s+z*c;}
 gl.bindVertexArray(null);gl.bindBuffer(gl.ARRAY_BUFFER,carBuffer);gl.bufferData(gl.ARRAY_BUFFER,v,gl.DYNAMIC_DRAW);gl.enableVertexAttribArray(program.position);gl.vertexAttribPointer(program.position,3,gl.FLOAT,false,0,0);gl.uniform3f(program.color,.94,.27,.13);
 if(carGeometry){gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,carIndexBuffer);gl.drawElements(gl.TRIANGLES,carGeometry.indices.length,gl.UNSIGNED_INT,0);}else gl.drawArrays(gl.TRIANGLES,0,v.length/3);
}
let carBuffer, carIndexBuffer;
function frame(ms){let dt=previous?Math.min((ms-previous)/1000,.05):0;previous=ms;let w=Math.round(canvas.clientWidth*Math.min(devicePixelRatio||1,2)),h=Math.round(canvas.clientHeight*Math.min(devicePixelRatio||1,2));if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}gl.viewport(0,0,w,h);gl.clearColor(.32,.48,.39,1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
 if(terrain){let accel=(keys.forward?1:0)-(keys.reverse?1:0);car.speed+=accel*12*dt;car.speed*=Math.exp(-1.2*dt);car.speed=Math.max(-7,Math.min(18,car.speed));car.angle+=((keys.left?1:0)-(keys.right?1:0))*Math.min(Math.abs(car.speed)/5,1.2)*dt*(car.speed<0?-1:1);car.x-=Math.sin(car.angle)*car.speed*dt;car.z-=Math.cos(car.angle)*car.speed*dt;let y=ground(car.x,car.z,car.y);if(y!==null&&Math.abs(y-car.y)<3)car.y=y;gl.uniformMatrix4fv(program.vp,false,matrix());gl.bindVertexArray(terrain.vao);gl.uniform3f(program.color,.66,.73,.52);gl.drawElements(gl.TRIANGLES,indexCount,gl.UNSIGNED_INT,0);renderCar();document.querySelector('#speed').textContent=Math.round(Math.abs(car.speed)*3.6);document.querySelector('#location').textContent=`${Math.round(car.x)}, ${Math.round(car.z)}`;}
 requestAnimationFrame(frame);
}
const keyMap={w:'forward',ArrowUp:'forward',s:'reverse',ArrowDown:'reverse',a:'left',ArrowLeft:'left',d:'right',ArrowRight:'right'};
window.addEventListener('keydown',e=>{let k=keyMap[e.key]||keyMap[e.key.toLowerCase()];if(k){keys[k]=true;e.preventDefault()}});window.addEventListener('keyup',e=>{let k=keyMap[e.key]||keyMap[e.key.toLowerCase()];if(k){keys[k]=false;e.preventDefault()}});window.addEventListener('blur',()=>Object.keys(keys).forEach(k=>keys[k]=false));
document.querySelectorAll('[data-key]').forEach(button=>{button.addEventListener('pointerdown',e=>{keys[button.dataset.key]=true;button.setPointerCapture(e.pointerId);e.preventDefault()});for(const event of ['pointerup','pointercancel','lostpointercapture'])button.addEventListener(event,()=>keys[button.dataset.key]=false)});
document.querySelector('#reset').addEventListener('click',reset);document.querySelector('#mapfile').addEventListener('change',async e=>{let f=e.target.files[0];if(!f)return;try{if(f.size>80*1024*1024)throw Error('File is too large.');upload(await f.arrayBuffer())}catch(err){fail(err.message)}e.target.value=''});
if(!gl)fail('WebGL 2 is required. Please try a compatible browser.');else try{
 program=initGL();carBuffer=gl.createBuffer();carIndexBuffer=gl.createBuffer();gl.enable(gl.DEPTH_TEST);requestAnimationFrame(frame);
 fetch('../.cache/research/smalltown.g2map').then(r=>{if(!r.ok)throw Error('No local map was found. Choose a previously saved .g2map file, or export one using README.md.');return r.arrayBuffer()}).then(upload).catch(e=>fail(e.message));
 // Optional locally generated asset; the box car remains if it is absent.
 fetch('../.cache/research/car.g2map').then(r=>{if(!r.ok)throw Error('Car export absent');return r.arrayBuffer()}).then(data=>{const model=parseGeometry(data);if(model.vertices.length>60000||model.indices.length>100000)throw Error('Car geometry too large');gl.bindVertexArray(null);gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,carIndexBuffer);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,model.indices,gl.STATIC_DRAW);carGeometry=model;document.querySelector('#car-status').textContent='Experimental untextured recovered car geometry';}).catch(()=>{});
}catch(e){fail(e.message)}
