'use strict';
const canvas = document.querySelector('#canvas'), ctx = canvas.getContext('2d');
const status = document.querySelector('#status'), loading = document.querySelector('#loading'), countLabel = document.querySelector('#count');
let vertices = [], faces = [], angleX = -0.35, angleY = 0.7, zoom = 1, dragging = null, animated = true;
const MAX_VERTICES = 250000, MAX_FACES = 100000, MAX_BYTES = 20 * 1024 * 1024;
function parseObj(text) {
  const vs = [], fs = [];
  for (const line of text.split(/\r?\n/)) {
    const s = line.trim().split(/\s+/);
    if (s[0] === 'v' && s.length >= 4) {
      const p = s.slice(1, 4).map(Number);
      if (p.every(Number.isFinite)) vs.push(p);
      if (vs.length > MAX_VERTICES) throw Error('Model exceeds the vertex limit.');
    } else if (s[0] === 'f' && s.length === 4) {
      const f = s.slice(1).map(x => Number(x.split('/')[0]));
      if (!f.every(x => Number.isInteger(x) && x > 0)) throw Error('Only positive triangle indices are supported.');
      fs.push(f.map(x => x - 1));
      if (fs.length > MAX_FACES) throw Error('Model exceeds the triangle limit.');
    }
  }
  if (!vs.length || !fs.length || fs.some(f => f.some(x => x >= vs.length))) throw Error('No valid triangle geometry found.');
  let min = [Infinity,Infinity,Infinity], max = [-Infinity,-Infinity,-Infinity];
  for (const v of vs) for (let i=0;i<3;i++) {min[i]=Math.min(min[i],v[i]);max[i]=Math.max(max[i],v[i]);}
  const center=min.map((x,i)=>(x+max[i])/2), size=Math.max(...max.map((x,i)=>x-min[i]));
  if (!Number.isFinite(size) || size < 1e-9) throw Error('The model has no measurable extent.');
  return {vs: vs.map(v=>v.map((x,i)=>(x-center[i])/size)), fs};
}
function load(text, name) {
  const result = parseObj(text); vertices = result.vs; faces = result.fs;
  status.textContent = `${name} · experimental geometry`; countLabel.textContent = `${vertices.length.toLocaleString()} VERTICES / ${faces.length.toLocaleString()} TRIANGLES`;
  loading.style.display='none'; angleX=-0.35; angleY=0.7; zoom=1;
}
function resize() { const r=canvas.getBoundingClientRect(), d=Math.min(devicePixelRatio||1,2); canvas.width=Math.round(r.width*d);canvas.height=Math.round(r.height*d); }
function draw() {
  const w=canvas.width,h=canvas.height; ctx.clearRect(0,0,w,h);
  if(vertices.length){
    if(animated && !dragging) angleY+=0.003;
    const cy=Math.cos(angleY),sy=Math.sin(angleY),cx=Math.cos(angleX),sx=Math.sin(angleX),scale=Math.min(w,h)*0.78*zoom;
    const projected=vertices.map(([x,y,z])=>{let xx=x*cy-z*sy,zz=x*sy+z*cy, yy=y*cx-zz*sx;zz=y*sx+zz*cx;return [w/2+xx*scale,h/2-yy*scale,zz];});
    const sorted=faces.map(f=>({f,z:(projected[f[0]][2]+projected[f[1]][2]+projected[f[2]][2])/3})).sort((a,b)=>a.z-b.z);
    for(const {f} of sorted){const a=projected[f[0]],b=projected[f[1]],c=projected[f[2]]; const area=(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
      if(Math.abs(area)<0.1)continue;
      const shade=Math.max(0,Math.min(1,Math.abs(area)/(scale*scale)*100));
      ctx.fillStyle=`rgb(${Math.round(79+shade*75)},${Math.round(114+shade*70)},${Math.round(89+shade*60)})`;
      ctx.strokeStyle='rgba(11,31,20,0.32)';ctx.lineWidth=Math.max(.5,w/2400);ctx.beginPath();ctx.moveTo(a[0],a[1]);ctx.lineTo(b[0],b[1]);ctx.lineTo(c[0],c[1]);ctx.closePath();ctx.fill();ctx.stroke();}
  }
  requestAnimationFrame(draw);
}
canvas.addEventListener('pointerdown',e=>{dragging=[e.clientX,e.clientY];canvas.setPointerCapture(e.pointerId)});
canvas.addEventListener('pointermove',e=>{if(dragging){angleY+=(e.clientX-dragging[0])*0.01;angleX+=(e.clientY-dragging[1])*0.01;dragging=[e.clientX,e.clientY]}});
canvas.addEventListener('pointerup',()=>dragging=null);canvas.addEventListener('pointercancel',()=>dragging=null);
canvas.addEventListener('wheel',e=>{e.preventDefault();zoom=Math.max(.35,Math.min(4,zoom*Math.exp(-e.deltaY*.001)))},{passive:false});
document.querySelector('#reset').addEventListener('click',()=>{angleX=-.35;angleY=.7;zoom=1});
document.querySelector('#model-file').addEventListener('change',async e=>{const f=e.target.files[0];if(!f)return;try{if(f.size>MAX_BYTES)throw Error('File exceeds the 20 MB limit.');load(await f.text(),f.name)}catch(err){status.textContent=err.message}e.target.value=''});
window.addEventListener('resize',resize);resize();draw();
// Optional local research output; not shipped in the repository.
fetch('../.cache/research/model.obj').then(r=>{if(!r.ok)throw Error();return r.text()}).then(t=>load(t,'Helicopter · local APK')).catch(()=>{loading.textContent='Choose a geometry-only OBJ exported with tools/pxc_mesh.py';status.textContent='No local model loaded — open an OBJ to begin';});
