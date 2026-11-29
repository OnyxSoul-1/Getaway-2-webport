const assert=require('node:assert/strict');
const {defaults,create}=require('../game/controls.js');
const bindings=Object.fromEntries(Object.entries(defaults).map(([k,v])=>[k,[...v]]));
const c=create(bindings);
c.down('KeyA');c.down('ArrowLeft');c.up('KeyA');assert(c.state().left,'alternate key remains held');
c.down('ArrowRight');assert(c.state().reverse,'two opposing keys reverse');c.up('ArrowLeft');assert(!c.state().reverse);c.clear();
c.touch(10,'left');c.touch(11,'right');assert(c.state().reverse,'two simultaneous touch pointers reverse');c.release(10);assert(!c.state().left&&c.state().right,'releasing one touch preserves the other');c.touch(12,'brake');assert(c.state().brake);c.clear();assert(!c.state().right&&!c.state().brake);
bindings.left[0]='KeyQ';c.down('KeyQ');assert(c.state().left,'remapped primary key works');
console.log('Control state tests passed.');
