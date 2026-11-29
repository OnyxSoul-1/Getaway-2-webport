// Input state is tracked per physical key/pointer so releasing one of two
// equivalent bindings never releases the other. No online storage is needed.
(function(root){
  'use strict';
  const defaults={left:['KeyA','ArrowLeft'],right:['KeyD','ArrowRight'],brake:['KeyS','ArrowDown'],item:['Space','KeyW','ArrowUp']};
  function create(bindings=defaults){
    let pressed=new Set(), touches=new Map();
    function active(action){return (bindings[action]||[]).some(k=>pressed.has(k)) || [...touches.values()].includes(action);}
    return {
      down(code){pressed.add(code);}, up(code){pressed.delete(code);},
      touch(id,action){touches.set(id,action);}, release(id){touches.delete(id);},
      clear(){pressed.clear();touches.clear();},
      state(){const left=active('left'),right=active('right');return {left,right,brake:active('brake'),item:active('item'),reverse:left&&right};},
      bindings
    };
  }
  const api={defaults,create};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.GameControls=api;
})(typeof globalThis!=='undefined'?globalThis:this);
