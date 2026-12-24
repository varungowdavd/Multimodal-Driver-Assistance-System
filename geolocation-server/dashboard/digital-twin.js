/* Original procedural vehicle geometry. Simulation only; no audio or hardware I/O. */
(function(root, factory){
  const api=factory(typeof module==='object'&&module.exports?require('./vehicle-mesh'):root.DriveSenseVehicle);
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.DriveSenseTwin=api;
})(typeof window!=='undefined'?window:globalThis,function(Vehicle){
  'use strict';
  const initialState=()=>({ac:false,playing:false,volume:50,lights:false,left:false,right:false});
  const actions=Object.freeze({
    air_conditioning_on:s=>({...s,ac:true}),
    air_conditioning_off:s=>({...s,ac:false}),
    play_music:s=>({...s,playing:true}),
    pause_music:s=>({...s,playing:false}),
    volume_up:s=>({...s,volume:Math.min(100,s.volume+10)}),
    volume_down:s=>({...s,volume:Math.max(0,s.volume-10)}),
    lights_on:s=>({...s,lights:true}),
    lights_off:s=>({...s,lights:false}),
    left_door_open:s=>({...s,left:true}),
    left_door_close:s=>({...s,left:false}),
    right_door_open:s=>({...s,right:true}),
    right_door_close:s=>({...s,right:false}),
    all_doors_open:s=>({...s,left:true,right:true}),
    all_doors_close:s=>({...s,left:false,right:false})
  });
  const labels={air_conditioning_on:'Climate enabled',air_conditioning_off:'Climate disabled',play_music:'Media playing (silent)',pause_music:'Media paused',volume_up:'Media volume increased',volume_down:'Media volume decreased',lights_on:'Headlights on',lights_off:'Headlights off',left_door_open:'Left door opened',left_door_close:'Left door closed',right_door_open:'Right door opened',right_door_close:'Right door closed',all_doors_open:'Both doors opened',all_doors_close:'Both doors closed',lights:'Headlights',left:'Left door',right:'Right door'};
  function applyIntent(state,intent){
    if(typeof intent!=='string'||!Object.hasOwn(actions,intent))return {state,handled:false,changed:false,description:'Unsupported simulation command'};
    const next=actions[intent](state);
    return {state:next,handled:true,changed:Object.keys(next).some(k=>next[k]!==state[k]),description:labels[intent]+(intent.startsWith('volume_')?' · '+next.volume+'%':'')};
  }
  function applyVoice(state,result){
    if(result?.accepted!==true||result?.executed!==false)return {state,handled:false,changed:false,description:'No simulated action applied'};
    return applyIntent(state,result.intent);
  }
  function manual(state,action){
    if(action==='reset')return initialState();
    if(['ac','playing','lights','left','right'].includes(action))return {...state,[action]:!state[action]};
    return applyIntent(state,action).state;
  }

  const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
  const {geometry,projectScene,draw}=Vehicle;
  const DEFAULT_YAW=.88, DEFAULT_PITCH=.33;
  function mount(doc,win){
    const el=id=>doc.getElementById(id),canvas=el('twinCanvas');
    if(!canvas)return null;
    // Keep the original Canvas fallback available on devices without WebGL.
    // A separate offscreen surface enables true depth testing and smooth shading.
    const ctx=canvas.getContext('2d'),media=win.matchMedia('(prefers-reduced-motion: reduce)');
    let studio=null,studioCanvas=null;
    try {
      studioCanvas=doc.createElement('canvas');
      const gl=studioCanvas.getContext('webgl',{alpha:true,antialias:true,premultipliedAlpha:false,preserveDrawingBuffer:true});
      if(gl)studio=Vehicle.renderer(gl);
      if(studio)studioCanvas.addEventListener('webglcontextlost',e=>{e.preventDefault();studio=null;redraw();});
    }catch(error){console.warn('Vehicle graphics fallback:',error.message);}
    let state=initialState(),angles={left:0,right:0},cabin=false,yaw=DEFAULT_YAW,pitch=DEFAULT_PITCH,orbit=false,visible=true,drag=null,raf=0,last=0,dirty=true;
    const pressed=(id,on)=>el(id).setAttribute('aria-pressed',String(on));
    function update(message){
      el('twinClimate').textContent=state.ac?'On':'Off';
      el('twinMedia').textContent=state.playing?'Playing (silent)':'Paused';
      el('twinVolume').textContent=state.volume+'%';
      el('twinHeadlights').textContent=state.lights?'On':'Off';
      el('twinDoors').textContent=state.left&&state.right?'Both open':state.left?'Left open':state.right?'Right open':'Closed';
      doc.querySelectorAll('[data-twin-action]').forEach(b=>{
        const a=b.dataset.twinAction;if(['ac','playing','left','right','lights'].includes(a))b.setAttribute('aria-pressed',String(state[a]));
      });
      if(message)el('twinLastAction').textContent=message;
      dirty=true;schedule();
    }
    function schedule(){if(ctx&&visible&&!doc.hidden&&!raf)raf=win.requestAnimationFrame(tick);}
    function tick(now){
      raf=0;
      if(!visible||doc.hidden)return;
      const motion=!media.matches,active=motion&&(orbit||state.ac&&cabin||state.playing&&cabin||['left','right'].some(k=>Math.abs(angles[k]-(state[k]?1.13:0))>.001));
      if(now-last<(studio?32:85)&&active){schedule();return;}
      const dt=last?Math.min(.1,(now-last)/1000):.016;last=now;
      if(orbit&&motion)yaw+=dt*.32;
      for(const k of ['left','right']){const target=state[k]?1.13:0;const prior=angles[k];angles[k]=!motion||Math.abs(prior-target)<.015?target:prior+(target-prior)*Math.min(1,dt*8);if(angles[k]!==prior)dirty=true;}
      if(active||dirty){
        const w=canvas.clientWidth,h=canvas.clientHeight,ratio=Math.min(1.5,win.devicePixelRatio||1);
        if(w&&h){const W=Math.round(w*ratio),H=Math.round(h*ratio);if(canvas.width!==W||canvas.height!==H){canvas.width=W;canvas.height=H;}ctx.setTransform(ratio,0,0,ratio,0,0);
          if(studio){
            try {
              if(studioCanvas.width!==W||studioCanvas.height!==H){studioCanvas.width=W;studioCanvas.height=H;}
              studio.draw(W,H,state,angles,cabin,yaw,pitch,motion?now/1000:0);
              ctx.clearRect(0,0,w,h);ctx.drawImage(studioCanvas,0,0,w,h);
            }catch(error){studio=null;console.warn('Vehicle graphics fallback:',error.message);}
          }
          if(!studio)draw(ctx,w,h,state,angles,cabin,yaw,pitch,motion?now/1000:0);}
        dirty=false;
      }
      if(active)schedule();
    }
    function redraw(){dirty=true;schedule();}
    function setCabin(value){cabin=value;pressed('twinCabin',cabin);el('twinCabin').textContent=cabin?'Exterior view':'Cabin cutaway';redraw();}
    function showDoor(intent){
      if(intent.startsWith('left')||intent.startsWith('right')||intent.startsWith('all_doors')){
        // Reveal the selected door from that side of the car.
        yaw=intent.startsWith('left')?-DEFAULT_YAW:DEFAULT_YAW;pitch=DEFAULT_PITCH;
        orbit=false;pressed('twinOrbit',false);setCabin(false);
      }
    }
    doc.querySelectorAll('[data-twin-action]').forEach(b=>b.addEventListener('click',()=>{
      const a=b.dataset.twinAction;state=manual(state,a);
      if(a==='ac'||a==='playing')setCabin(true);
      if(a==='left'||a==='right')showDoor(a);
      if(a==='lights'){yaw=DEFAULT_YAW;pitch=DEFAULT_PITCH;setCabin(false);}
      update(a==='reset'?'Simulation reset':a==='ac'?'Climate '+(state.ac?'on':'off'):a==='playing'?'Media '+(state.playing?'playing (silent)':'paused'):a==='left'||a==='right'?labels[a]+' '+(state[a]?'opened':'closed'):a==='lights'?'Headlights '+(state.lights?'on':'off'):labels[a]||'Manual simulation control');
    }));
    el('twinCabin').addEventListener('click',()=>setCabin(!cabin));
    el('twinOrbit').addEventListener('click',()=>{orbit=!orbit&&!media.matches;pressed('twinOrbit',orbit);redraw();});
    el('twinRotateLeft').addEventListener('click',()=>{yaw-=.36;redraw();});
    el('twinRotateRight').addEventListener('click',()=>{yaw+=.36;redraw();});
    el('twinResetView').addEventListener('click',()=>{yaw=DEFAULT_YAW;pitch=DEFAULT_PITCH;orbit=false;pressed('twinOrbit',false);setCabin(false);});
    canvas.addEventListener('pointerdown',e=>{drag=[e.clientX,e.clientY];canvas.setPointerCapture(e.pointerId);orbit=false;pressed('twinOrbit',false);});
    canvas.addEventListener('pointermove',e=>{if(!drag)return;yaw+=(e.clientX-drag[0])*.008;pitch=clamp(pitch+(e.clientY-drag[1])*.005,.12,1.1);drag=[e.clientX,e.clientY];redraw();});
    for(const event of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(event,()=>{drag=null;});
    function visibilityChanged(){last=0;if(visible&&!doc.hidden)redraw();else if(raf){win.cancelAnimationFrame(raf);raf=0;}}
    if(win.IntersectionObserver)new win.IntersectionObserver(entries=>{visible=entries[0].isIntersecting;visibilityChanged();},{threshold:0}).observe(canvas);
    doc.addEventListener?.('visibilitychange',visibilityChanged);
    if(win.ResizeObserver)new win.ResizeObserver(redraw).observe(canvas);else win.addEventListener('resize',redraw);
    function motionChange(){if(media.matches){orbit=false;pressed('twinOrbit',false);}el('twinOrbit').disabled=media.matches;redraw();}
    media.addEventListener?.('change',motionChange);motionChange();update('Ready · simulated vehicle');
    return {applyVoice(result){const outcome=applyVoice(state,result);if(outcome.handled){state=outcome.state; if(result.intent.startsWith('air_conditioning')||result.intent.endsWith('music'))setCabin(true);showDoor(result.intent);if(result.intent.startsWith('lights_')){yaw=DEFAULT_YAW;pitch=DEFAULT_PITCH;orbit=false;pressed('twinOrbit',false);setCabin(false);}update('Voice · '+outcome.description);}return outcome;},getState:()=>({...state})};
  }
  return {initialState,applyIntent,applyVoice,manual,geometry,projectScene,draw,mount};
});
