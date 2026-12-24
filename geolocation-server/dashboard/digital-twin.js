/* Original procedural vehicle geometry. Simulation only; no audio or hardware I/O. */
(function(root, factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.DriveSenseTwin=api;
})(typeof window!=='undefined'?window:globalThis,function(){
  'use strict';
  const initialState=()=>({ac:false,playing:false,volume:50,lights:false,left:false,right:false});
  const actions=Object.freeze({
    air_conditioning_on:s=>({...s,ac:true}),
    air_conditioning_off:s=>({...s,ac:false}),
    play_music:s=>({...s,playing:true}),
    pause_music:s=>({...s,playing:false}),
    volume_up:s=>({...s,volume:Math.min(100,s.volume+10)}),
    volume_down:s=>({...s,volume:Math.max(0,s.volume-10)})
  });
  const labels={air_conditioning_on:'Climate enabled',air_conditioning_off:'Climate disabled',play_music:'Media playing (silent)',pause_music:'Media paused',volume_up:'Media volume increased',volume_down:'Media volume decreased',lights:'Headlights',left:'Left door',right:'Right door'};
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

  const TAU=Math.PI*2;
  const bodyColor='#2b969c',edge='#13555e',glass='#1c3947';
  const palette={body:bodyColor,edge,glass};
  const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
  function shade(hex,factor){
    return '#'+hex.slice(1).match(/../g).map(v=>Math.round(clamp(parseInt(v,16)*factor,0,255)).toString(16).padStart(2,'0')).join('');
  }
  function geometry(state=initialState(),angles={left:0,right:0},cabin=false,time=0){
    const faces=[],lines=[];
    const face=(points,color,stroke=null,glow=false)=>faces.push({points,color,stroke,glow});
    const line=(points,color,width=1)=>lines.push({points,color,width});
    function box(x0,x1,y0,y1,z0,z1,c){
      const p=[[x0,y0,z0],[x1,y0,z0],[x1,y1,z0],[x0,y1,z0],[x0,y0,z1],[x1,y0,z1],[x1,y1,z1],[x0,y1,z1]];
      [[0,1,2,3],[4,7,6,5],[0,4,5,1],[3,2,6,7],[0,3,7,4],[1,5,6,2]].forEach((ix,i)=>face(ix.map(k=>p[k]),shade(c,[.8,.88,.65,1.13,.78,.98][i])));
    }
    // Beveled loft around the chassis, distinct hood, rear and sill profiles.
    const sections=[[-2.25,.81,.40,.76],[-2.02,1.02,.35,.91],[-1.40,1.08,.34,1.02],[.74,1.08,.34,1.00],[1.58,1.04,.35,.91],[2.08,.94,.38,.74],[2.25,.80,.41,.64]];
    const rings=sections.map(([z,w,b,t])=>[[-w*.84,b,z],[w*.84,b,z],[w,b+.14,z],[w,t-.12,z],[w*.84,t,z],[-w*.84,t,z],[-w,t-.12,z],[-w,b+.14,z]]);
    face(rings[0],shade(bodyColor,.65));face(rings.at(-1),shade(bodyColor,.83));
    for(let j=0;j<rings.length-1;j++)for(let i=0;i<8;i++) {
      const k=(i+1)%8;
      // Center side panel is replaced by moving doors.
      if(j===2&&(i===2||i===6)) {
        const side=i===2?'right':'left';
        if(angles[side]>.03)face([rings[j][i],rings[j][k],rings[j+1][k],rings[j+1][i]],'#183039');
        continue;
      }
      if(j===2&&i===4&&cabin)continue;
      face([rings[j][i],rings[j][k],rings[j+1][k],rings[j+1][i]],shade(bodyColor,[.48,.65,.83,1.10,1.25,1.06,.85,.62][i]));
    }
    // Cabin floor, dash, center console and upholstered seats.
    if(cabin){
    box(-.83,.83,.92,.97,-1.23,.80,'#202f37');
    box(-.78,.78,1.00,1.20,.61,.83,'#344859');
    box(-.15,.15,.99,1.14,-.65,.6,'#425462');
    for(const s of [-1,1])for(const z of [-.86,.04]){
      const x=s*.46;
      box(x-.23,x+.23,.96,1.10,z-.31,z+.24,'#9a7354');
      box(x-.23,x+.23,1.10,1.40,z-.32,z-.19,'#ac8260');
      box(x-.13,x+.13,1.40,1.50,z-.29,z-.21,'#c29a73');
    }
    // Dashboard screen and climate vents.
    face([[-.24,1.22,.62],[.24,1.22,.62],[.24,1.36,.62],[-.24,1.36,.62]],'#101b25');
    for(let i=0;i<5;i++){
      const h=state.playing?.025+.07*(.5+.5*Math.sin(time*3+i*1.8)):.014;
      const x=-.17+i*.075;
      face([[x,1.24,.615],[x+.04,1.24,.615],[x+.04,1.24+h,.615],[x,1.24+h,.615]],state.playing?'#efbb78':'#62717b');
    }
    if(state.ac&&cabin)for(const s of [-1,1])for(let j=0;j<6;j++){
      const u=(j/6+time*.35)%1,z=.56-u*1.48;
      const x=s*(.33+.14*u);
      line([[x-.14,1.25+.05*Math.sin(u*5),z],[x+.08,1.29+.06*Math.sin(u*5),z-.14]],'#83e4e9',2);
    }
    }
    // Roof and windshield frame; cutaway removes glazing for clear seat view.
    const a=[-.91,1.0,1.04],b=[.91,1.0,1.04],c=[.72,1.57,.38],d=[-.72,1.57,.38],e=[-.71,1.57,-.93],f=[.71,1.57,-.93],g=[.88,1.00,-1.49],h=[-.88,1.00,-1.49];
    if(!cabin){
      face([a,b,c,d],glass,'#5b8590');
      face([e,f,g,h],'#223c48','#5b8590');
      face([d,c,f,e],shade(bodyColor,1.22),'#69bac0');
      for(const s of [-1,1]){
        const x=s*.80;
        face([[s*.91,1.0,1.04],[s*.72,1.57,.38],[x,1.53,.14]],glass,edge);
        face([[s*.71,1.57,-.93],[s*.88,1.0,-1.49],[s*.94,1.0,-1.15]],glass,edge);
        face([[s*.79,1.53,-.67],[s*.71,1.57,-.93],[s*.94,1.0,-1.15],[s*.96,1.0,-.70]],glass,edge);
      }
    }
    for(const s of [-1,1]){
      const active=s<0?'left':'right',theta=-s*angles[active],hinge=.70;
      const rot=([x,y,z])=>[s*1.08+(x-s*1.08)*Math.cos(theta)+(z-hinge)*Math.sin(theta),y,hinge-(x-s*1.08)*Math.sin(theta)+(z-hinge)*Math.cos(theta)];
      const door=[[s*1.083,.48,-1.37],[s*1.083,.48,.70],[s*1.083,.88,.70],[s*1.083,.90,-1.37]];
      face(door.map(rot),shade(bodyColor,s<0?.91:1.02),'#154d54');
      face([[s*1.087,.80,-.95],[s*1.087,.83,-.95],[s*1.087,.83,-.68],[s*1.087,.80,-.68]].map(rot),'#c0d5d8');
      if(!cabin)face([[s*1.08,.90,-.69],[s*1.08,.89,.70],[s*.73,1.56,.38],[s*.75,1.56,-.67]].map(rot),glass,'#447b85');
      // Wheels are separate cylindrical meshes.
      for(const z of [-1.47,1.46]){
        const r=.465,y=.46,x=s*1.03,outer=x+s*.14,inner=x-s*.15,N=24;
        for(let j=0;j<N;j++){
          const t=j*TAU/N,u=(j+1)*TAU/N;
          const p=(xx,rr,aa)=>[xx,y+rr*Math.cos(aa),z+rr*Math.sin(aa)];
          face([p(inner,r,t),p(outer,r,t),p(outer,r,u),p(inner,r,u)],shade('#28313b',.68+.30*Math.abs(Math.sin(t))));
          face([p(outer,r,t),p(outer,r,u),p(outer+s*.005,.31,u),p(outer+s*.005,.31,t)],'#171f26');
          face([p(outer+s*.009,.31,t),p(outer+s*.009,.31,u),p(outer+s*.012,.095,u),p(outer+s*.012,.095,t)],j%4===0?'#9dafb8':'#45525b');
          face([[outer+s*.015,y,z],p(outer+s*.015,.095,t),p(outer+s*.015,.095,u)],'#b6c6ce');
        }
      }
      // Front and rear lamps, never imply vehicle actuation.
      face([[s*.32,.57,2.251],[s*.79,.57,2.251],[s*.79,.67,2.251],[s*.32,.67,2.251]],state.lights?'#e8ffff':'#8faeaf','#21515b',state.lights);
      face([[s*.35,.68,-2.251],[s*.78,.68,-2.251],[s*.78,.76,-2.251],[s*.35,.76,-2.251]],'#b94b3e');
    }
    face([[-.46,.46,2.252],[.46,.46,2.252],[.46,.57,2.252],[-.46,.57,2.252]],'#132d36');
    for(let i=-3;i<=3;i++){const x=i*.106;face([[x-.022,.475,2.254],[x+.022,.475,2.254],[x+.022,.545,2.254],[x-.022,.545,2.254]],'#749298');}
    for(const side of [-1,1])face([[side*.68,1.005,.74],[side*.70,1.005,.74],[side*.51,.918,1.58],[side*.49,.918,1.58]],'#75c2c2');
    return {faces,lines};
  }

  function projectScene(scene,width,height,yaw=.72,pitch=.44){
    const sy=Math.sin(yaw),cy=Math.cos(yaw),sp=Math.sin(pitch),cp=Math.cos(pitch);
    const scale=Math.min(width/6.6,height/4.2)*7.4;
    function project([x,y,z]){
      y-=.72;
      const depth=7.4-(x*sy*cp+y*sp+z*cy*cp);
      return {x:width/2+scale*(x*cy-z*sy)/depth,y:height*.54-scale*(-x*sy*sp+y*cp-z*cy*sp)/depth,depth};
    }
    const convert=(item)=>{const points=item.points.map(project);return {...item,points,depth:points.reduce((sum,p)=>sum+p.depth,0)/points.length}};
    return {faces:scene.faces.map(convert).sort((a,b)=>b.depth-a.depth),lines:scene.lines.map(convert),project};
  }
  function draw(ctx,width,height,state,angles,cabin,yaw,pitch,time){
    ctx.clearRect(0,0,width,height);
    const scene=projectScene(geometry(state,angles,cabin,time),width,height,yaw,pitch);
    function path(points,close){ctx.beginPath();points.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));if(close)ctx.closePath();}
    // Ground grid follows the orbit, giving a visible three-dimensional reference.
    ctx.strokeStyle='#55798732';ctx.lineWidth=1;
    for(let i=-4;i<=4;i++){
      path([scene.project([i,-.03,-3.6]),scene.project([i,-.03,3.6])],false);ctx.stroke();
      path([scene.project([-4,-.03,i]),scene.project([4,-.03,i])],false);ctx.stroke();
    }
    const shadow=[];for(let i=0;i<40;i++){const t=i*TAU/40;shadow.push(scene.project([1.39*Math.cos(t),-.018,2.45*Math.sin(t)]));}
    path(shadow,true);ctx.fillStyle='#030a0dbb';ctx.fill();
    for(const f of scene.faces){
      path(f.points,true);ctx.fillStyle=f.color;ctx.shadowBlur=f.glow?17:0;ctx.shadowColor='#9ffbff';ctx.fill();ctx.shadowBlur=0;
      if(f.stroke){ctx.strokeStyle=f.stroke;ctx.lineWidth=.8;ctx.stroke();}
    }
    for(const l of scene.lines){path(l.points,false);ctx.strokeStyle=l.color;ctx.lineWidth=l.width;ctx.stroke();}
  }

  function mount(doc,win){
    const el=id=>doc.getElementById(id),canvas=el('twinCanvas');
    if(!canvas)return null;
    const ctx=canvas.getContext('2d'),media=win.matchMedia('(prefers-reduced-motion: reduce)');
    let state=initialState(),angles={left:0,right:0},cabin=false,yaw=.72,pitch=.44,orbit=false,visible=true,drag=null,raf=0,last=0,dirty=true;
    const pressed=(id,on)=>el(id).setAttribute('aria-pressed',String(on));
    function update(message){
      el('twinClimate').textContent=state.ac?'On':'Off';
      el('twinMedia').textContent=state.playing?'Playing (silent)':'Paused';
      el('twinVolume').textContent=state.volume+'%';
      el('twinHeadlights').textContent=state.lights?'On':'Off';
      el('twinDoors').textContent=[state.left?'Left':'',state.right?'Right':''].filter(Boolean).join(' + ')||'Closed';
      doc.querySelectorAll('[data-twin-action]').forEach(b=>{
        const a=b.dataset.twinAction;if(['ac','playing','left','right','lights'].includes(a))b.setAttribute('aria-pressed',String(state[a]));
      });
      if(message)el('twinLastAction').textContent=message;
      dirty=true;schedule();
    }
    function schedule(){if(ctx&&visible&&!raf)raf=win.requestAnimationFrame(tick);}
    function tick(now){
      raf=0;
      if(!visible)return;
      const motion=!media.matches,active=motion&&(orbit||state.ac&&cabin||state.playing&&cabin||['left','right'].some(k=>Math.abs(angles[k]-(state[k]?1.13:0))>.01));
      if(now-last<32&&active){schedule();return;}
      const dt=Math.min(.1,(now-last)/1000);last=now;
      if(orbit&&motion)yaw+=dt*.32;
      for(const k of ['left','right']){const target=state[k]?1.13:0;angles[k]=!motion||Math.abs(angles[k]-target)<.015?target:angles[k]+(target-angles[k])*Math.min(1,dt*8);}
      if(active||dirty){
        const w=canvas.clientWidth,h=canvas.clientHeight,ratio=Math.min(2,win.devicePixelRatio||1);
        if(w&&h){const W=Math.round(w*ratio),H=Math.round(h*ratio);if(canvas.width!==W||canvas.height!==H){canvas.width=W;canvas.height=H;}ctx.setTransform(ratio,0,0,ratio,0,0);draw(ctx,w,h,state,angles,cabin,yaw,pitch,motion?now/1000:0);}
        dirty=false;
      }
      if(active)schedule();
    }
    function redraw(){dirty=true;schedule();}
    function setCabin(value){cabin=value;pressed('twinCabin',cabin);el('twinCabin').textContent=cabin?'Exterior view':'Cabin cutaway';redraw();}
    doc.querySelectorAll('[data-twin-action]').forEach(b=>b.addEventListener('click',()=>{
      const a=b.dataset.twinAction;state=manual(state,a);
      if(a==='ac'||a==='playing')setCabin(true);
      update(a==='reset'?'Simulation reset':a==='ac'?'Climate '+(state.ac?'on':'off'):a==='playing'?'Media '+(state.playing?'playing (silent)':'paused'):labels[a]||'Manual simulation control');
    }));
    el('twinCabin').addEventListener('click',()=>setCabin(!cabin));
    el('twinOrbit').addEventListener('click',()=>{orbit=!orbit&&!media.matches;pressed('twinOrbit',orbit);redraw();});
    el('twinRotateLeft').addEventListener('click',()=>{yaw-=.36;redraw();});
    el('twinRotateRight').addEventListener('click',()=>{yaw+=.36;redraw();});
    el('twinResetView').addEventListener('click',()=>{yaw=.72;pitch=.44;orbit=false;pressed('twinOrbit',false);setCabin(false);});
    canvas.addEventListener('pointerdown',e=>{drag=[e.clientX,e.clientY];canvas.setPointerCapture(e.pointerId);orbit=false;pressed('twinOrbit',false);});
    canvas.addEventListener('pointermove',e=>{if(!drag)return;yaw+=(e.clientX-drag[0])*.008;pitch=clamp(pitch+(e.clientY-drag[1])*.005,.12,1.1);drag=[e.clientX,e.clientY];redraw();});
    for(const event of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(event,()=>{drag=null;});
    if(win.IntersectionObserver)new win.IntersectionObserver(entries=>{visible=entries[0].isIntersecting;if(visible)redraw();else if(raf){win.cancelAnimationFrame(raf);raf=0;}},{threshold:0}).observe(canvas);
    if(win.ResizeObserver)new win.ResizeObserver(redraw).observe(canvas);else win.addEventListener('resize',redraw);
    function motionChange(){if(media.matches){orbit=false;pressed('twinOrbit',false);}el('twinOrbit').disabled=media.matches;redraw();}
    media.addEventListener?.('change',motionChange);motionChange();update('Ready · simulated vehicle');
    return {applyVoice(result){const outcome=applyVoice(state,result);if(outcome.handled){state=outcome.state; if(result.intent.startsWith('air_conditioning')||result.intent.endsWith('music'))setCabin(true);update('Voice · '+outcome.description);}return outcome;},getState:()=>({...state})};
  }
  return {initialState,applyIntent,applyVoice,manual,geometry,projectScene,draw,mount,palette};
});
