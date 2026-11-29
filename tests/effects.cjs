const assert=require('node:assert/strict');
const fx=require('../game/effects.js');
const effects=fx.create(),car={x:0,y:0,z:0,angle:0,vx:9,vz:-12,speed:15};
for(let i=0;i<100;i++){car.x+=.2;car.z-=.2;fx.update(effects,car,.05,i===3?10:0);}
assert(effects.marks.length>0&&effects.marks.length<=220,'drift leaves bounded marks');
assert(effects.particles.some(p=>p.type==='smoke'),'drift produces smoke');
fx.update(effects,car,.01,10);assert(effects.particles.some(p=>p.type==='spark'),'impact emits sparks');
const damage=fx.create();fx.update(damage,{...car,health:45},.1,0);assert(damage.particles.some(p=>p.type==='engineSmoke'),'damaged engine emits gray smoke');
fx.update(damage,{...car,health:10},.4,0);assert(damage.particles.some(p=>p.type==='darkSmoke'),'critical damage emits dark smoke');
for(let i=0;i<200;i++)fx.update(effects,{...car,speed:0,vx:0,vz:0},.05,0);
assert.equal(effects.marks.length,0);assert.equal(effects.particles.length,0);
console.log('Driving effects tests passed.');
