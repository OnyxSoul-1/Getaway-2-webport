const assert=require('node:assert/strict');
const physics=require('../game/physics.js');
const dt=.02;
// A smooth incline ending in a level platform: car should rise and continue
// its vertical momentum over the crest before falling back to the road.
const ramp=(x,z)=>z>0?0:z>-10?-z*.25:2.5;
const car={x:0,y:0,z:0,angle:0,vx:0,vz:-12,speed:12,grounded:true,vy:0,health:100};
let tookOff=false,landed=false,maxHeight=0,peakPitch=0;
for(let i=0;i<130;i++){
 car.z+=car.vz*dt;
 const landing=physics.verticalStep(car,dt,ramp);
 peakPitch=Math.max(peakPitch,car.terrainPitch||0);
 if(car.grounded===false){tookOff=true;maxHeight=Math.max(maxHeight,car.y-ramp(car.x,car.z));}
 if(landing>0)landed=true;
}
assert(tookOff&&maxHeight>.08,'uphill crest launches a moving car');
assert(landed&&car.grounded&&Math.abs(car.y-2.5)<1e-6,'gravity returns car to the platform');
assert(peakPitch>.1,'body pitches to match the ramp');
assert(car.health<=100,'landing keeps health bounded');

// The same hill resists climbing and helps the vehicle roll downhill.
const uphill={x:0,y:1,z:-4,angle:0,vx:0,vz:-10,speed:10,grounded:true,vy:0};
const downhill={...uphill,vz:10};
physics.verticalStep(uphill,dt,ramp);physics.verticalStep(downhill,dt,ramp);
assert(uphill.vz>-10 && downhill.vz>10,'gravity acts along the terrain slope');

// A drop must not teleport a car straight to the lower surface.
const ledge={x:0,y:4,z:0,angle:0,vx:0,vz:-10,speed:10,grounded:true,vy:0};
const stepGround=(x,z)=>z>-1?4:0;
let startedFall=false,foundLanding=false;
for(let i=0;i<110;i++){
 ledge.z+=ledge.vz*dt;
 const wasGrounded=ledge.grounded;
 const landing=physics.verticalStep(ledge,dt,stepGround);
 if(wasGrounded&&!ledge.grounded){startedFall=true;assert(ledge.y>3.9,'car leaves ledge without snapping to lower road');}
 if(landing>0)foundLanding=true;
}
assert(startedFall&&foundLanding&&ledge.grounded&&ledge.y===0,'car falls and lands at the lower level');
assert(ledge.health<100,'a hard landing damages the vehicle');
const flat={x:0,y:0,z:0,angle:0,vx:0,vz:-25,speed:25,grounded:true,vy:0};
for(let i=0;i<100;i++){flat.z+=flat.vz*dt;physics.verticalStep(flat,dt,()=>0);assert(flat.grounded&&flat.y===0,'level road does not produce false jumps');}
const air={x:0,y:3,z:0,angle:0,vx:0,vz:-12,speed:12,grounded:false,vy:2};
physics.drive(air,1,.1,physics.profiles.fast,false,false);
assert(air.vz>-12&&air.vz< -11.9,'engine does not accelerate the car midair');
assert(air.angle>0&&air.angle<.1,'air steering is limited');
// Do not teleport up a high ledge when its face lacks a collision mesh.
const tallStep={x:1,y:0,z:0,angle:0,vx:15,vz:0,speed:15,grounded:true,vy:0};
physics.verticalStep(tallStep,dt,x=>x>=1?4:0,physics.profiles.medium,{x:.7,z:0});
assert(tallStep.x===.7&&tallStep.y===0&&tallStep.speed===0,'too-high step blocks motion instead of snapping up');

// Airborne motion into a rising surface cannot tunnel through its upper side.
const slopeTouch={x:0,y:1,z:-1,angle:0,vx:0,vz:-10,speed:10,grounded:false,vy:-3};
const rising=(x,z)=>-z*1.2;
const touch=physics.verticalStep(slopeTouch,.02,rising,physics.profiles.medium,{x:0,z:-.8});
assert(touch>0&&slopeTouch.grounded&&Math.abs(slopeTouch.y-1.2)<1e-9,'airborne car lands on an approaching incline');
// Do not snap a car up through a surface it was already beneath.
const under={x:0,y:1,z:-1,angle:0,vx:0,vz:0,grounded:false,vy:-1};
physics.verticalStep(under,.02,()=>5,physics.profiles.medium,{x:0,z:-1});
assert(!under.grounded&&under.y<1,'overhead surface is not treated as a landing');
const stationary={x:0,y:0,z:0,angle:0,vx:0,vz:0,grounded:true,vy:0};
for(let i=0;i<100;i++)physics.verticalStep(stationary,dt,()=>0);
assert(stationary.grounded&&stationary.y===0,'stationary vehicle stays grounded');
console.log('Ramp, flight and landing regression tests passed.');
