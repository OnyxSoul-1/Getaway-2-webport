// Lightweight logic smoke test with a mocked WebGL API; not a rendering test.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const listeners = {};
let nextFrame;
const paletteSelections = [];
const requested = [];
const gl = {
  VERTEX_SHADER:1, FRAGMENT_SHADER:2, COMPILE_STATUS:3, LINK_STATUS:4,
  ARRAY_BUFFER:5, ELEMENT_ARRAY_BUFFER:6, STATIC_DRAW:7, DYNAMIC_DRAW:8,
  FLOAT:9, TRIANGLES:10, UNSIGNED_INT:11, DEPTH_TEST:12, COLOR_BUFFER_BIT:1, DEPTH_BUFFER_BIT:2,
  TEXTURE0:20,TEXTURE_2D:21,UNPACK_FLIP_Y_WEBGL:22,RGBA:23,UNSIGNED_BYTE:24,TEXTURE_MIN_FILTER:25,TEXTURE_MAG_FILTER:26,NEAREST:27,TEXTURE_WRAP_S:28,TEXTURE_WRAP_T:29,CLAMP_TO_EDGE:30,
  createShader:()=>({}),shaderSource(){},compileShader(){},getShaderParameter:()=>true,
  createProgram:()=>({}),attachShader(){},linkProgram(){},getProgramParameter:()=>true,
  useProgram(){},getAttribLocation:(_,name)=>name==='position'?0:1,getUniformLocation:(_,name)=>name,
  createVertexArray:()=>({}),bindVertexArray(){},createBuffer:()=>({}),bindBuffer(){},bufferData(){},
  enableVertexAttribArray(){},disableVertexAttribArray(){},vertexAttribPointer(){},deleteVertexArray(){},deleteBuffer(){},
  enable(){},disable(){},blendFunc(){},depthFunc(){},depthMask(){},colorMask(){},stencilMask(){},stencilFunc(){},stencilOp(){},uniform1f(){},viewport(){},clearColor(){},clear(){},uniformMatrix4fv(){},uniform3f(){},uniform1i(name,v){if(name==='usePalette')paletteSelections.push(v)},drawElements(){},drawArrays(){},
  createTexture:()=>({}),bindTexture(){},pixelStorei(){},texImage2D(){},texParameteri(){},activeTexture(){}
};
const elements = {};
function el(id) {
  return elements[id] ||= {textContent:'',hidden:id==='#settings',style:{},dataset:{},classList:{toggle(){}},clientWidth:1200,clientHeight:800,
    addEventListener(type, fn){listeners[id+':'+type]=fn;},getContext:()=>gl};
}
const vertices = [-40,0,-40, -20,0,-40, -20,0,-20, -40,0,-20];
const indices = [0,1,2,0,2,3];
const bytes = new ArrayBuffer(12+vertices.length*4+indices.length*4);
const view = new DataView(bytes);
view.setUint32(0,0x504d3247,true);view.setUint32(4,4,true);view.setUint32(8,6,true);
vertices.forEach((x,i)=>view.setFloat32(12+i*4,x,true));
indices.forEach((x,i)=>view.setUint32(12+vertices.length*4+i*4,x,true));
const sandbox = {
  document:{querySelector:el,querySelectorAll:()=>[]},
  window:{addEventListener(type,fn){listeners['window:'+type]=fn;}},
  console,devicePixelRatio:1,Math,Map,Number,Float32Array,Uint32Array,DataView,ArrayBuffer,Error,Blob,Image:class {set src(value){this.onload();}},
  ChunkGrid:require('../game/chunks.js'),GameControls:require('../game/controls.js'),DrivingEffects:require('../game/effects.js'),DrivingPhysics:require('../game/physics.js'),ChaseCamera:require('../game/camera.js'),
  URL:{createObjectURL:()=> 'blob:test',revokeObjectURL(){}},
  requestAnimationFrame:fn=>{nextFrame=fn;},fetch:async(url)=>{requested.push(url);return {ok:true,arrayBuffer:async()=>bytes};}
};
const context = vm.createContext(sandbox);
vm.runInContext(fs.readFileSync('game/game.js','utf8'),context);
setImmediate(()=>{
  assert(requested.includes('assets/smalltown.g2map'),'the included map should be requested');
  assert(requested.includes('assets/car.g2map'),'the included car should be requested');
  assert.equal(el('#overlay').hidden,true,'map should load');
  assert.equal(el('#save-map').hidden,false,'save button should appear');
  assert.equal(el('#save-map').href,'blob:test');
  assert.match(el('#car-status').textContent,/recovered car/);
  nextFrame(16);
  nextFrame(66);nextFrame(116);
  assert(Number(el('#speed').textContent)>0,'car should accelerate without input');
  const viewBefore = vm.runInContext('Array.from(matrix())', context);
  assert.equal(viewBefore[8],0,'camera looks along the world Z axis rather than diagonally');
  assert.notEqual(viewBefore[11],0,'camera uses perspective projection');
  const expectedFocal=1/Math.tan(40*Math.PI/360);
  assert(Math.abs(viewBefore[0]-(expectedFocal/(1200/800)))<1e-5,'camera uses a 40 degree vertical FOV');
  vm.runInContext('car.angle = Math.PI/2', context);
  assert.deepEqual(vm.runInContext('Array.from(matrix())', context), viewBefore,
    'heading changes do not snap camera before its next update');
  vm.runInContext('ChaseCamera.update(camera, car, 0.2)', context);
  const viewAfter = vm.runInContext('Array.from(matrix())', context);
  assert.notDeepEqual(viewAfter,viewBefore,'camera rotates smoothly to follow the car');
  assert(vm.runInContext('camera.yaw > 0 && camera.yaw < Math.PI/2',context));
  listeners['window:keydown']({key:'ArrowLeft',preventDefault(){}});
  assert.equal(vm.runInContext('input.state().left', context),true);
  listeners['window:keyup']({key:'ArrowLeft',preventDefault(){}});
  assert.equal(vm.runInContext('input.state().left', context),false);
  assert.throws(()=>vm.runInContext('parseGeometry(new ArrayBuffer(1))',context),/invalid/);
  const v2 = new ArrayBuffer(12+vertices.length*4+4*8+indices.length*4), d = new DataView(v2);
  d.setUint32(0,0x324d3247,true);d.setUint32(4,4,true);d.setUint32(8,6,true);
  vertices.forEach((x,i)=>d.setFloat32(12+i*4,x,true));
  d.setFloat32(12+vertices.length*4,0.25,true);
  indices.forEach((x,i)=>d.setUint32(12+vertices.length*4+4*8+i*4,x,true));
  context.v2=v2;
  assert.equal(vm.runInContext('parseGeometry(v2).uvs[0]',context),0.25);
  vm.runInContext('upload(v2)',context);nextFrame(166);
  assert(paletteSelections.includes(1),'UV geometry with a palette should enable palette sampling');
  assert(paletteSelections.includes(0),'older geometry without UVs should use flat color');
  console.log('Game logic smoke test passed (mocked WebGL, not real browser rendering).');
});
