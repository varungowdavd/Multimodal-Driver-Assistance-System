'use strict';
/* CPU-friendly 3D scene: projected XYZ geometry with orbit and top views.
   Positions use the same synthetic metres/bearings as the Socket.IO clients.
   Vehicle icons are illustrative, not to physical scale. */
(function(){
  const TAU=Math.PI*2;
  class RadarScene {
    constructor(canvas){
      this.canvas=canvas;this.ctx=canvas.getContext('2d');
      this.drivers=[];this.received=new Set();this.connected=false;
      this.top=false;this.orbit=false;this.yaw=-.46;this.tilt=.54;this.last=0;
      this.media=matchMedia('(prefers-reduced-motion: reduce)');
      this.reduce=this.media.matches;this.inView=true;this.frame=null;this.dirty=true;
      this.sizeDirty=true;
      this.animate=now=>{
        this.frame=null;
        if(!this.visible())return;
        const target=this.top?1:.54;
        const animated=this.motionNeeded();
        if(animated&&this.last!==0&&now-this.last<32){this.schedule();return;}
        const dt=this.last?Math.min(100,now-this.last):16;this.last=now;
        if(this.reduce||Math.abs(this.tilt-target)<.002)this.tilt=target;
        else this.tilt+=(target-this.tilt)*.12;
        if(this.orbit&&!this.reduce&&!this.top)this.yaw+=dt*.00035;
        if(this.sizeDirty)this.resize();
        if(animated||this.dirty)this.draw(now);
        this.dirty=false;
        if(this.motionNeeded())this.schedule();
      };
      this.observer=new ResizeObserver(()=>{this.sizeDirty=true;this.invalidate();});this.observer.observe(canvas);
      if(typeof IntersectionObserver==='function')new IntersectionObserver(entries=>{
        this.inView=entries[0].isIntersecting;this.visibilityChanged();
      }).observe(canvas);
      document.addEventListener('visibilitychange',()=>this.visibilityChanged());
      this.media.addEventListener?.('change',()=>{this.reduce=this.media.matches;if(this.reduce)this.orbit=false;this.invalidate();});
      this.schedule();
    }
    visible(){return this.inView&&!document.hidden;}
    motionNeeded(){return !this.reduce&&(this.connected||this.orbit||Math.abs(this.tilt-(this.top?1:.54))>.002);}
    schedule(){if(this.visible()&&this.frame===null)this.frame=requestAnimationFrame(this.animate);}
    invalidate(){this.dirty=true;this.schedule();}
    visibilityChanged(){
      this.last=0;
      if(!this.visible()){
        if(this.frame!==null)cancelAnimationFrame(this.frame);
        this.frame=null;return;
      }
      this.sizeDirty=true;this.invalidate();
    }
    resize(){
      const rect=this.canvas.getBoundingClientRect(),ratio=Math.min(2,devicePixelRatio||1);
      this.w=Math.max(1,rect.width);this.h=Math.max(1,rect.height);
      const W=Math.round(this.w*ratio),H=Math.round(this.h*ratio);
      if(this.canvas.width!==W||this.canvas.height!==H){this.canvas.width=W;this.canvas.height=H;}
      this.ctx.setTransform(ratio,0,0,ratio,0,0);this.sizeDirty=false;
    }
    setDrivers(drivers){this.drivers=drivers.map(d=>({...d}));this.invalidate();}
    setConnected(value){this.connected=value;if(!value)this.received.clear();this.invalidate();}
    receive(name){this.received.add(name);this.invalidate();}
    toggleTop(){this.top=!this.top;if(this.top){this.orbit=false;this.yaw=0;}else this.yaw=-.46;this.invalidate();return this.top;}
    toggleOrbit(){if(this.reduce)return false;this.orbit=!this.orbit;if(this.orbit)this.top=false;this.invalidate();return this.orbit;}
    project(x,y,z=0){
      const angle=this.yaw,c=Math.cos(angle),s=Math.sin(angle);
      const u=x*c-y*s,v=x*s+y*c;
      const scale=Math.min(this.w*.44/800,(this.h-65)/(1600*Math.max(.5,this.tilt)));
      return [this.w/2+u*scale,this.h*.53-v*scale*this.tilt-z*scale*Math.sqrt(Math.max(.05,1-this.tilt*this.tilt))];
    }
    line(points,color,width=1,close=false){
      const ctx=this.ctx;if(!points.length)return;ctx.beginPath();
      points.forEach((p,i)=>{const [x,y]=this.project(...p);if(i)ctx.lineTo(x,y);else ctx.moveTo(x,y);});
      if(close)ctx.closePath();ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke();
    }
    poly(points,fill,stroke=null){
      const ctx=this.ctx;ctx.beginPath();
      points.forEach((p,i)=>{const [x,y]=this.project(...p);if(i)ctx.lineTo(x,y);else ctx.moveTo(x,y);});
      ctx.closePath();ctx.fillStyle=fill;ctx.fill();if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=.7;ctx.stroke();}
    }
    ring(radius,color,width=1,fill){
      const pts=[];for(let i=0;i<=96;i++){const a=i*TAU/96;pts.push([Math.cos(a)*radius,Math.sin(a)*radius,0]);}
      if(fill)this.poly(pts,fill);this.line(pts,color,width,true);
    }
    vehicle(x,y,source,color,active){
      const body=source?45:34,length=source?64:48,roof=source?32:25;
      const box=(w,l,z)=>[[x-w,y-l,z],[x+w,y-l,z],[x+w,y+l,z],[x-w,y+l,z]];
      const ground=box(body,length,0),base=box(body,length,15),top=box(body*.7,length*.5,roof);
      this.poly(ground,'#07172960');this.poly([ground[0],ground[1],base[1],base[0]],'#0b192e','#677e9a');
      this.poly([ground[1],ground[2],base[2],base[1]],'#1a3652','#677e9a');
      this.poly([ground[3],ground[0],base[0],base[3]],'#142940','#677e9a');
      this.poly(base,color,'#d3e8faaa');
      this.poly([base[0],base[1],top[1],top[0]],'#193552','#a9c6df88');
      this.poly([base[1],base[2],top[2],top[1]],'#294b6e','#a9c6df88');
      this.poly(top,'#c8e5f5','#b5dbed');
      const [px,py]=this.project(x,y,roof);const ctx=this.ctx;
      if(active){ctx.beginPath();ctx.arc(px,py,11,0,TAU);ctx.strokeStyle='#ffc077';ctx.lineWidth=2;ctx.stroke();}
    }
    draw(now){
      if(!this.w||!this.h)return;
      const ctx=this.ctx,w=this.w,h=this.h;ctx.clearRect(0,0,w,h);
      const bg=ctx.createRadialGradient(w*.51,h*.51,12,w*.51,h*.51,w*.62);
      bg.addColorStop(0,'#273e5e');bg.addColorStop(.72,'#16263e');bg.addColorStop(1,'#111d30');ctx.fillStyle=bg;ctx.fillRect(0,0,w,h);
      for(let n=-800;n<=800;n+=200){
        this.line([[n,-800,0],[n,800,0]],'#7497bd17');
        this.line([[-800,n,0],[800,n,0]],'#7497bd17');
      }
      this.ring(800,'#5a789950',1,'#86bdf607');
      this.ring(500,'#70b1ff',1.5,'#418afa15');
      this.ring(250,'#88b8f52b',1);
      this.line([[-850,0,0],[850,0,0]],'#92b3d843');this.line([[0,-850,0],[0,850,0]],'#92b3d843');
      if(this.connected&&!this.reduce){
        const a=now*.00065;const pts=[[0,0,0]];
        for(let i=0;i<=32;i++){const t=a-i*.022;pts.push([Math.cos(t)*500,Math.sin(t)*500,0]);}
        this.poly(pts,'#61b3ff23');
        this.line([[0,0,0],[Math.cos(a)*500,Math.sin(a)*500,0]],'#79bdff85',1.5);
      }
      const [rx,ry]=this.project(0,500,0);ctx.font='10px Segoe UI, sans-serif';ctx.fillStyle='#a6caff';ctx.fillText('500 m',rx+5,ry-6);
      const points=this.drivers.map(d=>{
        const a=d.bearing*Math.PI/180;return {...d,x:d.meters*Math.sin(a),y:d.meters*Math.cos(a)};
      }).sort((a,b)=>this.project(a.x,a.y)[1]-this.project(b.x,b.y)[1]);
      for(const d of points){
        const rec=this.received.has(d.name),source=d.name==='A',near=d.meters<=500;
        const color=rec?'#ffb35b':source?'#4a97ff':near?'#40cba5':'#8c9eb4';
        const [px,py]=this.project(d.x,d.y,0),[tx,ty]=this.project(d.x,d.y,45);
        if(this.connected&&near&&!source){this.line([[0,0,0],[d.x,d.y,0]],rec?'#ffc06e85':'#56d5b460',rec?1.4:1);}
        this.vehicle(d.x,d.y,source,color,rec);
        ctx.beginPath();ctx.arc(px,py,source?3:2.5,0,TAU);ctx.fillStyle=color;ctx.fill();
        const dx=d.name==='B'?17:d.name==='A'?-28:12,dy=source?21:-11;
        ctx.strokeStyle='#95b0d090';ctx.lineWidth=.8;ctx.beginPath();ctx.moveTo(tx,ty);ctx.lineTo(tx+dx,ty+dy);ctx.stroke();
        const label=source?'YOU':d.name+' · '+d.meters+'m';
        ctx.font='600 10px Segoe UI, sans-serif';ctx.fillStyle=rec?'#ffe0b6':'#d9e7f9';
        ctx.fillText(label,Math.max(5,Math.min(w-ctx.measureText(label).width-5,tx+dx+(dx<0?-7:2))),ty+dy+(dy>0?10:-3));
      }
    }
  }
  window.DriveSenseRadar=RadarScene;
})();
