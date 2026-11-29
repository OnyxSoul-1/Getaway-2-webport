// Real Chromium/WebGL checks against the staged site, or a deployed Netlify
// preview via PREVIEW_URL. CHROMIUM_PATH optionally uses an existing browser.
// The local server is loopback-only and is not started for a deployed site.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '../build/netlify');
const mime = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.json':'application/json','.g2map':'application/octet-stream'};

async function main() {
  let origin, server;
  if(process.env.PREVIEW_URL){
    const url=new URL(process.env.PREVIEW_URL);
    assert(url.protocol==='https:' && url.hostname.endsWith('.netlify.app') && !url.username && !url.password && !url.port && !url.search && !url.hash && ['/', '/game', '/game/'].includes(url.pathname),
      'PREVIEW_URL must be the HTTPS root or /game/ URL of a netlify.app site');
    origin=url.origin;
  }else{
    assert(fs.existsSync(path.join(root, 'game', 'index.html')), 'Run npm run build:preview first');
    server = http.createServer((req,res)=>{
    let pathname;
    try { pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname); }
    catch (_) { res.writeHead(400).end(); return; }
    let file=path.resolve(root, '.'+pathname);
    if (!file.startsWith(root+path.sep) && file!==root) { res.writeHead(403).end(); return; }
    try { if (fs.statSync(file).isDirectory()) file=path.join(file,'index.html'); }
    catch (_) { res.writeHead(404).end(); return; }
    if (!fs.existsSync(file)) { res.writeHead(404).end(); return; }
    res.writeHead(200, {'Content-Type':mime[path.extname(file)]||'application/octet-stream'});
    fs.createReadStream(file).pipe(res);
    });
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    origin=`http://127.0.0.1:${server.address().port}`;
  }
  let browser;
  try {
    browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH || undefined,
      args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
    const page=await browser.newPage({viewport:{width:720,height:540}});
    page.setDefaultTimeout(30000);
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    assert.equal((await page.goto(origin+'/game/',{waitUntil:'load'})).status(),200);
    await page.waitForFunction(()=>document.querySelector('#overlay').hidden && carGeometry && roster.length>0, null, {timeout:60000});
    assert.equal(await page.locator('#vehicle option').count(),15,'bundled roster loads');
    assert.equal(await page.evaluate(()=>gl.getContextAttributes().stencil),true,'stencil buffer supports occlusion');
    const started=await page.evaluate(()=>({z:car.z,spin:car.wheelSpin}));
    await page.waitForFunction(s=>car.z<s.z-.5 && car.wheelSpin!==s.spin,started,{timeout:30000});
    await page.keyboard.down('ArrowLeft');
    await page.waitForFunction(()=>car.angle>.05 && camera.yaw>.01,null,{timeout:30000});
    await page.keyboard.down('ArrowRight');
    assert.equal(await page.evaluate(()=>input.state().reverse),true,'both steering keys request reverse');
    await page.keyboard.up('ArrowLeft');await page.keyboard.up('ArrowRight');
    await page.keyboard.down('ArrowDown');
    await page.waitForFunction(()=>car.speed<.1,null,{timeout:30000});
    await page.keyboard.up('ArrowDown');
    await page.selectOption('#vehicle','Taxi');
    await page.waitForFunction(()=>activeCarId==='Taxi' && carGeometry.rearPivots.length===2,null,{timeout:30000});
    for(const name of ['Gamble','Miami','SmallTown_B','smalltown']){
      await page.selectOption('#map-select',name);
      await page.waitForFunction(n=>document.querySelector('#overlay').hidden && document.querySelector('#map-select').value===n && document.querySelector('#map-name').textContent===document.querySelector('#map-select').selectedOptions[0].textContent.toUpperCase(),name,{timeout:90000});
      assert.equal(await page.evaluate(()=>DrivingPhysics.carBlocked(walls,car,car.x,car.z)),false,`${name} has a clear spawn`);
      const drive=await page.evaluate(()=>{
        reset();let lowest=car.y;
        for(let i=0;i<400;i++){
          const previous={x:car.x,z:car.z};
          DrivingPhysics.step(car,0,.025,DrivingPhysics.profiles.medium,walls,{});
          DrivingPhysics.verticalStep(car,.025,ground,DrivingPhysics.profiles.medium,previous);
          lowest=Math.min(lowest,car.y);
        }
        return {lowest,floor:fallbackLevel,y:car.y};
      });
      assert(Number.isFinite(drive.y)&&drive.lowest>=drive.floor-1,`${name} does not fall indefinitely through missing terrain`);
    }
    await page.selectOption('#vehicle','MonsterTruck');
    await page.waitForFunction(()=>activeCarId==='MonsterTruck' && car.footprint.maxZ>2,null,{timeout:30000});
    await page.click('#settings-open');
    await page.selectOption('#control-mode','touch');
    await page.selectOption('#paint','police');
    await page.click('#bind-left');await page.keyboard.press('KeyQ');
    assert.equal(await page.locator('#bind-left').inputValue(),'KeyQ','key can be remapped');
    await page.click('#settings-close');
    assert.equal(await page.locator('[data-key="left"]').isVisible(),true,'touch controls can be enabled');
    await page.keyboard.down('KeyQ');
    assert.equal(await page.evaluate(()=>input.state().left),true,'remapped key controls the car');
    await page.keyboard.up('KeyQ');
    await page.evaluate(()=>{car.health=28;car.damageCooldown=0;});
    await page.waitForFunction(()=>document.querySelector('#health-label').textContent==='28%' && effects.particles.some(p=>p.type==='darkSmoke'),null,{timeout:30000});
    await page.click('#reset');
    assert.equal(await page.evaluate(()=>car.health),100,'reset restores vehicle health');

    // Exercise the same ground sampling and vehicle step as the animation loop
    // over a synthetic ramp and level landing area in the real browser.
    const jumpResult=await page.evaluate(()=>{
      const v=[-10,0,10,10,0,10,-10,0,0,10,0,0,-10,2.5,-10,10,2.5,-10,-10,2.5,-100,10,2.5,-100];
      const ids=[0,2,1,1,2,3,2,4,3,3,4,5,4,6,5,5,6,7];
      const buf=new ArrayBuffer(12+v.length*4+ids.length*4),d=new DataView(buf);
      d.setUint32(0,0x504d3247,true);d.setUint32(4,v.length/3,true);d.setUint32(8,ids.length,true);
      v.forEach((n,i)=>d.setFloat32(12+i*4,n,true));ids.forEach((n,i)=>d.setUint32(12+v.length*4+i*4,n,true));
      upload(buf);Object.assign(car,{x:0,y:0,z:0,angle:0,vx:0,vz:-12,speed:12,vy:0,grounded:true,health:100,wrecked:false,damageCooldown:0});
      let flew=false,landed=false,peak=0;
      for(let i=0;i<125;i++){
       const previous={x:car.x,z:car.z};
       DrivingPhysics.step(car,0,.02,DrivingPhysics.profiles.medium,walls,{});
       const impact=DrivingPhysics.verticalStep(car,.02,ground,DrivingPhysics.profiles.medium,previous);
       if(!car.grounded){flew=true;peak=Math.max(peak,car.airborne);}
       if(impact>0)landed=true;
      }
      return {flew,landed,peak};
    });
    assert(jumpResult.flew && jumpResult.landed && jumpResult.peak>.05, 'car launches from a ramp and lands under gravity');

    // The reference framing leaves the car below center, showing more road ahead.
    const framing=await page.evaluate(()=>{
      Object.assign(car,{x:0,y:0,z:0,angle:0,vx:0,vz:0});camera=ChaseCamera.reset(car);
      const m=matrix(), y=m[13], w=m[15];
      return (1-y/w)/2;
    });
    assert(framing>.60 && framing<.72, 'car is framed in the lower part of the view');

    // A recovered surface below zero must remain above the fallback plane.
    const lowSurface=await page.evaluate(()=>{
      const verts=[-20,-6,-20,20,-6,-20,20,-6,20,-20,-6,20],ids=[0,1,2,0,2,3];
      const buf=new ArrayBuffer(12+verts.length*4+ids.length*4),d=new DataView(buf);
      d.setUint32(0,0x504d3247,true);d.setUint32(4,4,true);d.setUint32(8,6,true);
      verts.forEach((x,i)=>d.setFloat32(12+i*4,x,true));ids.forEach((x,i)=>d.setUint32(12+verts.length*4+i*4,x,true));
      upload(buf);gl.bindBuffer(gl.ARRAY_BUFFER,seamBuffer);
      const first=new Float32Array(3);gl.getBufferSubData(gl.ARRAY_BUFFER,0,first);
      return {surface:ground(0,0,-6),fallback:first[1]};
    });
    assert(Math.abs(lowSurface.surface+6)<1e-6 && lowSurface.fallback<lowSurface.surface,'fallback floor does not hide below-zero map geometry');

    // Fill only wholly empty cells: recovered surfaces must stay untouched.
    const gapFill=await page.evaluate(()=>{
      const verts=[-32,0,-8,-16,0,-8,-16,0,8,-32,0,8,32,0,-8,48,0,-8,48,0,8,32,0,8],ids=[0,1,2,0,2,3,4,5,6,4,6,7];
      const buf=new ArrayBuffer(12+verts.length*4+ids.length*4),d=new DataView(buf);
      d.setUint32(0,0x504d3247,true);d.setUint32(4,verts.length/3,true);d.setUint32(8,ids.length,true);
      verts.forEach((x,i)=>d.setFloat32(12+i*4,x,true));ids.forEach((x,i)=>d.setUint32(12+verts.length*4+i*4,x,true));
      upload(buf);
      return {empty:emptyFillCells.has('0,0'),occupied:emptyFillCells.has('-2,0'),height:ground(8,4,0),count:fillVertices};
    });
    assert(gapFill.empty&&!gapFill.occupied&&gapFill.height===0&&gapFill.count>0,'placeholder fills empty cells without covering recovered geometry');

    // Build a small test scene and exercise the same depth/stencil drawing
    // sequence at four chase headings. Read back pixels so an open road cannot
    // accidentally produce a cyan x-ray, but a wall in front does.
    const visibility=await page.evaluate(()=>{
      function scene(obstacle){
        const verts=[-20,0,-20,20,0,-20,20,0,20,-20,0,20],ids=[0,1,2,0,2,3];
        function wall(a,b){const n=verts.length/3;verts.push(a[0],0,a[1],b[0],0,b[1],b[0],10,b[1],a[0],10,a[1]);ids.push(n,n+1,n+2,n,n+2,n+3);}
        if(obstacle){wall([-3,3],[3,3]);wall([3,3],[3,-3]);wall([3,-3],[-3,-3]);wall([-3,-3],[-3,3]);}
        const buf=new ArrayBuffer(12+verts.length*4+ids.length*4),d=new DataView(buf);
        d.setUint32(0,0x504d3247,true);d.setUint32(4,verts.length/3,true);d.setUint32(8,ids.length,true);
        verts.forEach((x,i)=>d.setFloat32(12+4*i,x,true));ids.forEach((x,i)=>d.setUint32(12+verts.length*4+4*i,x,true));upload(buf);
      }
      function render(angle){
        Object.assign(car,{x:0,y:0,z:0,angle,speed:0,vx:0,vz:0,roll:0,pitch:0,wheelSpin:0,wheelSteer:0});camera=ChaseCamera.reset(car);
        gl.viewport(0,0,canvas.width,canvas.height);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT|gl.STENCIL_BUFFER_BIT);
        const visible=visibleChunks();gl.uniformMatrix4fv(program.vp,false,matrix());gl.uniform1i(program.xray,0);gl.uniform1i(program.occluder,0);gl.uniform1f(program.opacity,1);drawSeams(visible);drawMap(visible);
        gl.enable(gl.STENCIL_TEST);gl.stencilMask(255);gl.stencilFunc(gl.ALWAYS,1,255);gl.stencilOp(gl.KEEP,gl.KEEP,gl.REPLACE);gl.depthFunc(gl.LEQUAL);gl.depthMask(false);gl.colorMask(false,false,false,false);
        gl.uniform1i(program.occluder,1);gl.uniform1f(program.occluderFloor,.65);drawMap(visible);gl.uniform1i(program.occluder,0);gl.colorMask(true,true,true,true);gl.stencilMask(0);gl.stencilFunc(gl.EQUAL,1,255);gl.depthFunc(gl.GREATER);renderCar(true);
        gl.disable(gl.STENCIL_TEST);gl.stencilMask(255);gl.depthFunc(gl.LESS);gl.depthMask(true);renderCar(false);
        const pixels=new Uint8Array(canvas.width*canvas.height*4);gl.readPixels(0,0,canvas.width,canvas.height,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
        let cyan=0;for(let i=0;i<pixels.length;i+=4)if(pixels[i]>=44&&pixels[i]<=48&&pixels[i+1]>=228&&pixels[i+2]>=253)cyan++;
        return {cyan,error:gl.getError()};
      }
      const angles=[0,Math.PI/2,Math.PI,-Math.PI/2];scene(false);const clear=angles.map(render);scene(true);return {clear,blocked:angles.map(render)};
    });
    assert(visibility.clear.every(r=>r.cyan===0 && r.error===0),'no x-ray glow on open ground');
    assert(visibility.blocked.every(r=>r.cyan>10 && r.error===0),'x-ray appears behind walls at every chase angle');
    assert.deepEqual(errors,[],'no uncaught browser errors');
    console.log('Chromium preview checks passed: loading, driving, controls, roster, damage, and occlusion.');
  } finally {
    if(browser) await browser.close();
    if(server) await new Promise(resolve=>server.close(resolve));
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
