// Lightweight prototype-only driving effects. Bounded buffers avoid an
// ever-growing list on long offline sessions.
(function(root){
 'use strict';
 function create(){return {marks:[],particles:[],last:null,emit:0,engineEmit:0};}
 function update(e,car,dt,impact,rearPivots,landing=0){
  for(const p of e.particles){p.life-=dt;p.x+=p.vx*dt;p.y+=p.vy*dt;p.z+=p.vz*dt;p.vy-=3*dt;}
  e.particles=e.particles.filter(p=>p.life>0);
  for(const m of e.marks)m.life-=dt;
  e.marks=e.marks.filter(m=>m.life>0);
  const fx=-Math.sin(car.angle),fz=-Math.cos(car.angle),rx=Math.cos(car.angle),rz=-Math.sin(car.angle);
  const lateral=Math.abs(car.vx*fz-car.vz*fx);
  const drifting=car.grounded!==false&&car.speed>8&&(lateral>2 || Math.abs(car.roll||0)>.045);
  // Recovered models have different wheelbases. Their rear wheel pivots are
  // in +Z-forward model space, rotated by π into the driving convention.
  const rear=rearPivots?.length===2 ? rearPivots.map(([x,,z])=>[
   car.x-x*Math.cos(car.angle)-z*Math.sin(car.angle),car.y+.04,
   car.z+x*Math.sin(car.angle)-z*Math.cos(car.angle)
  ]) : [-.65,.65].map(side=>[car.x-fx*1.45+rx*side,car.y+.04,car.z-fz*1.45+rz*side]);
  if(drifting&&e.last){for(let i=0;i<2;i++){const a=e.last[i],b=rear[i];if(Math.hypot(a[0]-b[0],a[2]-b[2])<3)e.marks.push({a,b,life:8});}}
  e.last=drifting?rear:null;e.emit-=dt;
  if(drifting&&e.emit<=0){e.emit=.08;for(const r of rear)e.particles.push({x:r[0],y:r[1]+.25,z:r[2],vx:-car.vx*.08,vy:.8,vz:-car.vz*.08,life:1.2,max:1.2,type:'smoke'});}
  e.engineEmit-=dt;
  const health=car.health??100;
  if(health<60 && e.engineEmit<=0){
   e.engineEmit=health<30?.12:.28;
   e.particles.push({x:car.x+fx*1.4,y:car.y+1,z:car.z+fz*1.4,vx:-car.vx*.03,vy:1.4,vz:-car.vz*.03,life:1.4,max:1.4,type:health<30?'darkSmoke':'engineSmoke'});
  }
  if(landing>2){
   for(const r of rear)for(let i=0;i<3;i++)e.particles.push({x:r[0],y:r[1]+.12,z:r[2],vx:(i-1)*1.2-car.vx*.04,vy:.6+i*.3,vz:-car.vz*.04+(1-i)*.6,life:.7,max:.7,type:'dust'});
  }
  if(impact>3){for(let i=0;i<4;i++)e.particles.push({x:car.x+fx*1.7,y:car.y+.4,z:car.z+fz*1.7,vx:-fx*(2+i*.4)+rx*(i-1.5),vy:2+i*.3,vz:-fz*(2+i*.4)+rz*(i-1.5),life:.35,max:.35,type:'spark'});}
  if(e.marks.length>220)e.marks.splice(0,e.marks.length-220);
  if(e.particles.length>80)e.particles.splice(0,e.particles.length-80);
 }
 const api={create,update};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.DrivingEffects=api;
})(typeof globalThis!=='undefined'?globalThis:this);
