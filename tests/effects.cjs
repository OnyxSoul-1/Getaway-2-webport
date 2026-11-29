const assert=require('node:assert/strict');
const fx=require('../game/effects.js');
const effects=fx.create(),car={x:0,y:0,z:0,angle:0,vx:9,vz:-12,speed:15};
for(let i=0;i<100;i++){car.x+=.2;car.z-=.2;fx.update(effects,car,.05,i===3?10:0);}
assert(effects.marks.length>0&&effects.marks.length<=220,'drift leaves bounded marks');
assert(effects.particles.some(p=>p.type==='smoke'),'drift produces smoke');
fx.update(effects,car,.01,10);assert(effects.particles.some(p=>p.type==='spark'),'impact emits sparks');
const wheelTracks=fx.create(), pivots=[[1,.3,-2],[-1,.3,-2]];
fx.update(wheelTracks,{...car,x:0,z:0,angle:0},.05,0,pivots);
assert.deepEqual(wheelTracks.last.map(p=>[p[0],p[2]]),[[-1,2],[1,2]],'effects start at the selected model rear wheel pivots');
fx.update(wheelTracks,{...car,x:1,z:0,angle:Math.PI/2},.05,0,pivots);
assert(Math.abs(wheelTracks.last[0][0]-3)<1e-8&&Math.abs(wheelTracks.last[0][2]-1)<1e-8,'rear wheel tracks rotate with vehicle heading');
const damage=fx.create();fx.update(damage,{...car,health:45},.1,0);assert(damage.particles.some(p=>p.type==='engineSmoke'),'damaged engine emits gray smoke');
fx.update(damage,{...car,health:10},.4,0);assert(damage.particles.some(p=>p.type==='darkSmoke'),'critical damage emits dark smoke');
for(let i=0;i<200;i++)fx.update(effects,{...car,speed:0,vx:0,vz:0},.05,0);
assert.equal(effects.marks.length,0);assert.equal(effects.particles.length,0);
console.log('Driving effects tests passed.');
