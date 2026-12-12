// Scene-only gesture handling. The click gate is shared by canvas and pad buttons.
export class SceneGestures{
 constructor(world,canvas,pads){this.world=world;this.canvas=canvas;this.pads=pads;this.pointers=new Map();this.suppressUntil=0;this.moved=false;this.startDistance=0;
  const onScene=el=>el===canvas||pads.contains(el);
  document.addEventListener('pointerdown',e=>{if(!onScene(e.target))return;this.pointers.set(e.pointerId,{x:e.clientX,y:e.clientY,startX:e.clientX,startY:e.clientY});if(this.pointers.size===1)this.moved=false;if(this.pointers.size===2){const[a,b]=[...this.pointers.values()];this.startDistance=Math.hypot(a.x-b.x,a.y-b.y);this.startZoom=world.zoomLevel;this.moved=true;this.suppressUntil=Infinity;}});
  document.addEventListener('pointermove',e=>{const old=this.pointers.get(e.pointerId);if(!old)return;const prev={...old};old.x=e.clientX;old.y=e.clientY;
   if(this.pointers.size>=2){const[a,b]=[...this.pointers.values()];world.zoomTo(this.startZoom*Math.hypot(a.x-b.x,a.y-b.y)/Math.max(1,this.startDistance));this.moved=true;e.preventDefault();}
   else if(world.zoomLevel>1&&Math.hypot(old.x-old.startX,old.y-old.startY)>6){this.moved=true;this.suppressUntil=Infinity;const a=world.point(prev.x,prev.y),b=world.point(old.x,old.y);if(a&&b)world.pan(a.x-b.x,a.z-b.z);e.preventDefault();}
  },{passive:false});
  const release=e=>{if(!this.pointers.has(e.pointerId))return;this.pointers.delete(e.pointerId);if(this.moved)this.suppressUntil=performance.now()+300;if(this.pointers.size===1){const p=[...this.pointers.values()][0];p.startX=p.x;p.startY=p.y;}};
  document.addEventListener('pointerup',release);document.addEventListener('pointercancel',release);
  document.addEventListener('wheel',e=>{if(!onScene(e.target))return;e.preventDefault();const delta=e.deltaMode===1?e.deltaY*16:e.deltaMode===2?e.deltaY*300:e.deltaY;world.zoomTo(world.zoomLevel*Math.exp(-Math.max(-300,Math.min(300,delta))*.0015));this.suppressUntil=performance.now()+180;},{passive:false});
 }
 blocked(){return this.pointers.size>1||performance.now()<this.suppressUntil;}
}
