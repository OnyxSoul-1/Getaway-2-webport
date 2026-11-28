// Lightweight logic smoke test with a mocked WebGL API; not a rendering test.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const listeners = {};
let nextFrame;
const gl = {
  VERTEX_SHADER:1, FRAGMENT_SHADER:2, COMPILE_STATUS:3, LINK_STATUS:4,
  ARRAY_BUFFER:5, ELEMENT_ARRAY_BUFFER:6, STATIC_DRAW:7, DYNAMIC_DRAW:8,
  FLOAT:9, TRIANGLES:10, UNSIGNED_INT:11, DEPTH_TEST:12, COLOR_BUFFER_BIT:1, DEPTH_BUFFER_BIT:2,
  createShader:()=>({}),shaderSource(){},compileShader(){},getShaderParameter:()=>true,
  createProgram:()=>({}),attachShader(){},linkProgram(){},getProgramParameter:()=>true,
  useProgram(){},getAttribLocation:()=>0,getUniformLocation:()=>({}),
  createVertexArray:()=>({}),bindVertexArray(){},createBuffer:()=>({}),bindBuffer(){},bufferData(){},
  enableVertexAttribArray(){},vertexAttribPointer(){},deleteVertexArray(){},deleteBuffer(){},
  enable(){},viewport(){},clearColor(){},clear(){},uniformMatrix4fv(){},uniform3f(){},drawElements(){},drawArrays(){}
};
const elements = {};
function el(id) {
  return elements[id] ||= {textContent:'',hidden:false,style:{},dataset:{},clientWidth:1200,clientHeight:800,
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
  console,devicePixelRatio:1,Math,Map,Number,Float32Array,Uint32Array,DataView,ArrayBuffer,Error,Blob,
  URL:{createObjectURL:()=> 'blob:test',revokeObjectURL(){}},
  requestAnimationFrame:fn=>{nextFrame=fn;},fetch:async()=>({ok:true,arrayBuffer:async()=>bytes})
};
const context = vm.createContext(sandbox);
vm.runInContext(fs.readFileSync('game/game.js','utf8'),context);
setImmediate(()=>{
  assert.equal(el('#overlay').hidden,true,'map should load');
  assert.equal(el('#save-map').hidden,false,'save button should appear');
  assert.equal(el('#save-map').href,'blob:test');
  assert.match(el('#car-status').textContent,/recovered car/);
  nextFrame(16);
  listeners['window:keydown']({key:'w',preventDefault(){}});
  nextFrame(66);nextFrame(116);
  assert(Number(el('#speed').textContent)>0,'keyboard input should accelerate the car');
  assert.throws(()=>vm.runInContext('parseGeometry(new ArrayBuffer(1))',context),/invalid/);
  console.log('Game logic smoke test passed (mocked WebGL, not real browser rendering).');
});
