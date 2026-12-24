/* DriveSense original studio coupe — procedural, licensed with project code.
   Structured mesh with true depth rendering; no downloaded car model. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.DriveSenseVehicle=api;})(typeof window==='undefined'?globalThis:window,function(){
'use strict';
const TAU=Math.PI*2,clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const add=(a,b)=>a.map((v,i)=>v+b[i]),sub=(a,b)=>a.map((v,i)=>v-b[i]),mul=(a,x)=>a.map(v=>v*x);
const dot=(a,b)=>a.reduce((v,x,i)=>v+x*b[i],0),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const unit=a=>mul(a,1/(Math.hypot(...a)||1));
const mix=(a,b,t)=>a+(b-a)*t;
const M={
  paint:['#4084a1',.78,0], trim:['#17232b',.28,0], rubber:['#171b20',.08,0],
  rim:['#a8bac3',.82,0], darkRim:['#35444d',.68,0], brake:['#bc7144',.35,0],
  glass:['#213c50',.9,0], leather:['#b17e51',.18,0], stitching:['#e1b68b',.15,0],
  carpet:['#222a2d',.03,0], lampOff:['#a5c0cb',.84,0], lampOn:['#cbf8ff',.65,.92],
  tail:['#b62e39',.6,.22], screen:['#102531',.62,0], accent:['#67d5c8',.35,.55],
  amber:['#efb66a',.38,.5], ground:['#17232c',0,0,1]
};
const profile=[
 [-2.30,.70,.71,.41],[-2.20,.90,.84,.36],[-2.03,1.01,.99,.29],[-1.80,1.065,1.04,.28],
 [-1.48,1.09,1.06,.27],[-1.11,1.065,1.035,.28],[-.75,1.025,.995,.28],[-.10,1.015,.985,.28],
 [.57,1.035,1.035,.29],[.98,1.075,1.06,.29],[1.45,1.09,1.035,.28],
 [1.80,1.055,.955,.29],[2.06,1.00,.84,.32],[2.25,.88,.73,.39],[2.32,.60,.64,.43]
];
// Monotone cubic interpolation gives soft curvature without overshooting.
function at(z,i,rows=profile){
  if(z<=rows[0][0])return rows[0][i];if(z>=rows.at(-1)[0])return rows.at(-1)[i];
  let j=0;while(rows[j+1][0]<z)j++;const a=rows[j],b=rows[j+1],t=(z-a[0])/(b[0]-a[0]);
  const d=(b[i]-a[i])/(b[0]-a[0]);
  function slope(k){if(k<=0||k>=rows.length-1)return 0;const p=rows[k-1],q=rows[k],r=rows[k+1];const x=(q[i]-p[i])/(q[0]-p[0]),y=(r[i]-q[i])/(r[0]-q[0]);return x*y<=0?0:2*x*y/(x+y);}
  const m=slope(j)*(b[0]-a[0]),n=slope(j+1)*(b[0]-a[0]);
  return (2*t*t*t-3*t*t+1)*a[i]+(t*t*t-2*t*t+t)*m+(-2*t*t*t+3*t*t)*b[i]+(t*t*t-t*t)*n;
}
const wheelZ=[-1.49,1.49],wheelY=.455,wheelR=.455;
function arch(z){let y=at(z,3);for(const center of wheelZ){const d=Math.abs(z-center);if(d<.515)y=Math.max(y,wheelY+Math.sqrt(.515**2-d*d));}return Math.min(y,at(z,2)-.048);}
function sidePoint(s,z,u){const w=at(z,1),top=at(z,2),bottom=arch(z);return [s*(w-.09*(1-u)**2-.045*u**5),mix(bottom,top,u),z];}
function topPoint(z,t){const w=at(z,1),height=at(z,2),edge=w-.045;return [edge*t,height+.075*(1-t*t)+.018*(1-t*t)**2,z];}
const roof=[
 [-1.63,.68,1.025,.95],[-1.40,.70,1.20,.94],[-1.06,.74,1.43,.91],[-.76,.75,1.515,.90],[-.26,.75,1.535,.91],[.20,.73,1.50,.93],[.47,.70,1.36,.96],[.80,.68,1.06,.98]
];
function roofPoint(z,t){return [at(z,1,roof)*t,at(z,2,roof)+.035*(1-t*t),z];}
function windowPoint(s,z,u){const r=roofPoint(z,s),base=[s*(at(z,1)-.065),at(z,2)+.012,z];return [mix(base[0],r[0],u),mix(base[1],r[1],u),z];}
function geometry(state={},angles={left:0,right:0},cabin=false,time=0,rig=false){
 const faces=[],lines=[];let part=0;
 function tri(p,n,material){const m=M[material]||M.paint;faces.push({points:p,normals:n,color:m[0],shine:m[1],emission:m[2],ground:!!m[3],glow:m[2]>.8,part});}
 function quad(a,b,c,d,mat,ns=null){const normal=unit(cross(sub(b,a),sub(d,a)));const n=ns||[normal,normal,normal,normal];tri([a,b,c],[n[0],n[1],n[2]],mat);tri([a,c,d],[n[0],n[2],n[3]],mat);}
 function patch(fn,a,b,c,d,nu,nv,mat,flip=false){
   // Keep the surface curved while bounding CPU mesh construction.
   nu=Math.max(1,Math.ceil(nu*.72));nv=Math.max(1,Math.ceil(nv*.72));
   const pos=[],norm=[];
   for(let i=0;i<=nu;i++){pos[i]=[];norm[i]=[];for(let j=0;j<=nv;j++){
     const u=mix(a,b,i/nu),v=mix(c,d,j/nv),p=fn(u,v);
     const du=sub(fn(Math.min(b,u+.0005),v),fn(Math.max(a,u-.0005),v));
     const dv=sub(fn(u,Math.min(d,v+.0005)),fn(u,Math.max(c,v-.0005)));
     pos[i][j]=p;norm[i][j]=mul(unit(cross(du,dv)),flip?-1:1);
   }}
   for(let i=0;i<nu;i++)for(let j=0;j<nv;j++)quad(pos[i][j],pos[i+1][j],pos[i+1][j+1],pos[i][j+1],mat,[norm[i][j],norm[i+1][j],norm[i+1][j+1],norm[i][j+1]]);
 }
 function ellipsoid(center,r,mat,nu=20,nv=10,transform=p=>p,roundness=1){
   const rounded=x=>Math.sign(x)*Math.pow(Math.abs(x),roundness);
   patch((a,b)=>transform([center[0]+r[0]*rounded(Math.cos(a)*Math.sin(b)),center[1]+r[1]*rounded(Math.cos(b)),center[2]+r[2]*rounded(Math.sin(a)*Math.sin(b))]),0,TAU,.002,Math.PI-.002,nu,nv,mat,true);
 }
 function box(x0,x1,y0,y1,z0,z1,mat,trans=p=>p){const p=[[x0,y0,z0],[x1,y0,z0],[x1,y1,z0],[x0,y1,z0],[x0,y0,z1],[x1,y0,z1],[x1,y1,z1],[x0,y1,z1]].map(trans);for(const [a,b,c,d] of [[0,3,2,1],[4,5,6,7],[0,1,5,4],[3,7,6,2],[0,4,7,3],[1,2,6,5]])quad(p[a],p[b],p[c],p[d],mat);}
 function ribbon(fn,a,b,n,mat,thick=.018){patch((u,v)=>add(fn(u),[0,v,0]),a,b,-thick/2,thick/2,n,1,mat);}
 // Deep underfloor and studio ground plane.
 quad([-8,-.018,-8],[-8,-.018,8],[8,-.018,8],[8,-.018,-8],'ground');
 box(-.77,.77,.24,.42,-2.00,2.02,'trim');
 // Hood and tail deck; leave a real opening for the cabin.
 for(const [a,b] of [[-2.30,-1.55],[.80,2.32]])patch(topPoint,a,b,-1,1,26,20,'paint');
 // body ends, front intake, rear diffuser
 for(const z of [-2.30,2.32]){
   patch((u,v)=>{const width=at(z,1)-.045;return [u*width,mix(at(z,3),topPoint(z,u)[1],v),z]},-1,1,0,1,16,5,'paint',z<0);
 }
 // Extended lower nose and intake.
 ellipsoid([0,.486,2.318],[.52,.070,.035],'trim',28,8);
 for(let i=-4;i<=4;i++)box(i*.093-.010,i*.093+.010,.453,.511,2.349,2.353,'darkRim');
 for(const s of [-1,1]){
   // Continuous curved fenders with arch cut-outs, real door opening in the middle.
   patch((z,u)=>sidePoint(s,z,u),-2.30,-1.045,0,1,42,9,'paint',s>0);
   patch((z,u)=>sidePoint(s,z,u),.69,2.32,0,1,46,9,'paint',s>0);
   // Dark inner rocker and shoulder edge.
   patch((z,u)=>[s*(at(z,1)-.045-u*.22),at(z,2)+.005*(1-u),z],-1.55,.80,0,1,35,5,'paint',s<0);
   box(s<0?-.98:.83,s<0?-.83:.98,.28,.39,-1.04,.69,'trim');
   patch((z,u)=>[s*(at(z,1)-.13),mix(.42,at(z,2)-.04,u),z],-1.045,.69,0,1,18,4,'carpet',s>0);
   const theta=-s*(angles[s<0?'left':'right']||0),pivot=sidePoint(s,.68,.5);
   if(rig)part=s<0?1:2;
   const transform=p=>{if(rig)return p;const x=p[0]-pivot[0],z=p[2]-pivot[2];return [pivot[0]+x*Math.cos(theta)+z*Math.sin(theta),p[1],pivot[2]-x*Math.sin(theta)+z*Math.cos(theta)];};
   patch((z,u)=>transform(sidePoint(s,z,u)),-1.033,.678,0,1,34,10,'paint',s>0);
   // Door character line and polished sill with actual cut edges.
   ribbon(z=>transform(add(sidePoint(s,z,.80),[s*.013,0,0])),-1.02,.67,34,'darkRim',.013);
   ribbon(z=>transform(add(sidePoint(s,z,.16),[s*.014,0,0])),-1.015,.67,30,'trim',.028);
   for(const z of [-1.033,.678])patch((u,v)=>transform(add(sidePoint(s,z,u),[-s*v*.045,0,0])),0,1,0,1,9,1,'trim');
   const handle=sidePoint(s,-.78,.83);
   ellipsoid(add(handle,[s*.012,.003,0]),[.023,.019,.105],'rim',12,6,transform);
   // Frameless side window rotates with the front door.
   if(!cabin){
     patch((z,u)=>transform(windowPoint(s,z,u)),-1.00,.67,.02,.97,35,9,'glass',s>0);
     ribbon(z=>transform(windowPoint(s,z,.04)),-1.00,.67,30,'rim',.017);
     part=0;
     patch((z,u)=>windowPoint(s,z,u),-1.52,-1.045,.02,.98,20,7,'glass',s>0);
     patch((z,u)=>windowPoint(s,z,u),-1.065,-1.006,0,1,3,8,'trim',s>0);
     patch((z,u)=>windowPoint(s,z,u),.675,.78,0,1,6,8,'trim',s>0);
   }
   // Mirror follows the door; small polished stalk and streamlined housing.
   if(rig)part=s<0?1:2;
   const mirror=[s*1.095,1.115,.57];
   ellipsoid(mirror,[.18,.065,.145],'paint',18,8,transform);
   ellipsoid(add(mirror,[0,0,-.085]),[.135,.047,.045],'glass',16,7,transform);
   part=0;
   // Curved headlight follows the front shoulder rather than a block.
   patch((z,u)=>{const p=sidePoint(s,z,.76);return [p[0]+s*.009,p[1]+u,z]},1.89,2.23,-.037,.025,14,4,state.lights?'lampOn':'lampOff',s>0);
   patch((u,v)=>[s*mix(.10,.54,u),mix(.600,.609,u)+v,2.323],0,1,-.020,.020,20,3,'trim',s<0);
   patch((u,v)=>[s*mix(.12,.535,u),mix(.605,.614,u)+v,2.325],0,1,-.009,.009,20,3,state.lights?'lampOn':'lampOff',s<0);
   patch((z,u)=>{const p=sidePoint(s,z,.83);return [p[0]+s*.012,p[1]+u,z]},-2.25,-1.95,-.025,.027,12,3,'tail',s>0);
   patch((u,v)=>[s*mix(.18,.64,u),.645+v,-2.303],0,1,-.025,.025,20,3,'tail',s>0);
   // Tires: rounded radial profile, deep rim, brake disc and ten tapered spokes.
   for(const z of wheelZ){
     const center=s*.965,outer=s*1.107,inner=s*.815;
     const tire=[[inner,.315],[inner,.395],[s*.855,.445],[s*.905,.455],[s*1.05,.455],[outer,.423],[outer,.34],[s*1.092,.307]];
     for(let j=0;j<tire.length-1;j++){
       const [x0,r0]=tire[j],[x1,r1]=tire[j+1];
       patch((a,v)=>[mix(x0,x1,v),wheelY+mix(r0,r1,v)*Math.cos(a),z+mix(r0,r1,v)*Math.sin(a)],0,TAU,0,1,40,2,'rubber',s<0);
     }
     const radial=(x,r0,r1,mat)=>patch((a,v)=>[x,wheelY+mix(r0,r1,v)*Math.cos(a),z+mix(r0,r1,v)*Math.sin(a)],0,TAU,0,1,40,2,mat,s>0);
     radial(s*1.095,.02,.312,'darkRim');radial(s*1.112,.287,.332,'rim');radial(s*1.116,.07,.267,'darkRim');
     ellipsoid([s*1.120,wheelY+.115,z-.12],[.018,.075,.042],'brake',12,6);
     for(let k=0;k<10;k++){
       const a=k*TAU/10;
       const p=(r,t)=>[s*1.125,wheelY+r*Math.cos(t),z+r*Math.sin(t)];
       quad(p(.075,a-.16),p(.295,a+.045),p(.295,a+.13),p(.075,a+.16),'rim');
       quad(p(.075,a+.16),p(.295,a+.13),add(p(.295,a+.13),[-s*.018,0,0]),add(p(.075,a+.16),[-s*.018,0,0]),'darkRim');
     }
     radial(s*1.13,.0,.089,'rim');radial(s*1.132,.0,.040,'trim');
   }
 }
 // Cabin furnishings have depth and remain inside the moving doors.
 if(cabin||angles.left>.025||angles.right>.025){
   box(-.80,.80,.44,.52,-1.30,.69,'carpet');
   for(const s of [-1,1])for(const z of [-.91,.03]){
     const x=s*.45;
     ellipsoid([x,.71,z],[.255,.11,.31],'leather',20,12,p=>p,.48);
     ellipsoid([x,1.01,z-.24],[.235,.30,.115],'leather',24,12,p=>p,.55);
     ellipsoid([x,1.28,z-.25],[.135,.085,.085],'leather',20,12,p=>p,.45);
     for(const side of [-1,1])ellipsoid([x+side*.19,.76,z],[.055,.095,.27],'stitching',12,6);
   }
   ellipsoid([0,.93,.63],[.84,.16,.21],'trim',28,10);
   ellipsoid([0,.68,-.04],[.12,.13,.64],'trim',16,8);
   box(-.20,.20,1.02,1.17,.43,.45,'screen');
   for(let i=0;i<7;i++){if(rig&&state.playing)part=5+i;box(-.166+i*.047,-.137+i*.047,1.04,1.04+(state.playing?(rig?.085:.025+.062*(.5+.5*Math.sin(time*3+i))):0.013),.425,.429,state.playing?'amber':'darkRim');}part=0;
   // Steering wheel, not an actual vehicle input.
   patch((a,b)=>[-.43+(.145+.025*Math.cos(b))*Math.cos(a),1.03+(.145+.025*Math.cos(b))*Math.sin(a),.46+.025*Math.sin(b)],0,TAU,0,TAU,28,8,'trim');
   ellipsoid([-.43,1.03,.45],[.065,.045,.025],'rim',14,6);
   if(state.ac&&cabin)for(const s of [-1,1])for(let j=0;j<5;j++){
     const u=(j/5+time*.35)%1;if(rig)part=s<0?3:4;
     ellipsoid([s*(.27+.22*u),1.14+.05*Math.sin(u*5),.48-u*1.3],[.035,.025,.12],'accent',10,5);
   }part=0;
 }
 if(!cabin){
   // Smooth aero roof and curved rear/front glazing. The side glass meets the same profile.
   patch(roofPoint,-.99,.20,-1,1,32,18,'paint');
   patch(roofPoint,-1.63,-.99,-1,1,22,18,'glass');
   patch(roofPoint,.20,.80,-1,1,22,18,'glass');
   patch(roofPoint,.17,.22,-1,1,3,18,'trim');
   patch(roofPoint,-1.015,-.965,-1,1,3,18,'trim');
 }
 return {faces,lines};
}
const color=hex=>hex.slice(1).match(/../g).map(v=>parseInt(v,16)/255);
function flatten(scene){const values=new Float32Array(scene.faces.length*3*13);let i=0;for(const f of scene.faces){const rgb=color(f.color);for(let j=0;j<3;j++){values.set([...f.points[j],...f.normals[j],...rgb,f.shine,f.emission,f.ground?1:0,f.part||0],i);i+=13;}}return values;}
function camera(w,h,yaw,pitch){
 const eye=[Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch)],right=[Math.cos(yaw),0,-Math.sin(yaw)],up=cross(eye,right);
 const distance=7.05,scale=Math.min(w/6.35,h/4.15)*distance;
 return {eye,right,up,distance,scale,target:[0,.78,0]};
}
function projectScene(scene,w,h,yaw=.88,pitch=.29){
 const c=camera(w,h,yaw,pitch);
 const project=p=>{const q=sub(p,c.target),depth=c.distance-dot(c.eye,q);return {x:w/2+dot(c.right,q)*c.scale/depth,y:h*.48-dot(c.up,q)*c.scale/depth,depth};};
 return {faces:scene.faces.map(f=>{const points=f.points.map(project);return {...f,points,depth:points.reduce((a,p)=>a+p.depth,0)/points.length};}).sort((a,b)=>b.depth-a.depth),lines:[],project};
}
function lighting(f,eye){
 const n=unit(f.normals.reduce(add,[0,0,0])),nn=dot(n,eye)<0?mul(n,-1):n;
 const k=unit([-.45,.84,.64]),fill=unit([.68,.4,-.46]),half=unit(add(k,eye));
 const diffuse=.38+.68*Math.max(0,dot(nn,k))+.29*Math.max(0,dot(nn,fill));
 const spec=f.shine*(.27*Math.pow(Math.max(0,dot(nn,half)),24)+.19*Math.pow(1-Math.abs(dot(nn,eye)),3));
 return '#'+color(f.color).map(x=>Math.round(255*clamp(x*diffuse+spec+f.emission*.25,0,1)).toString(16).padStart(2,'0')).join('');
}
// CPU fallback with the same mesh (no WebGL required).
function draw(ctx,w,h,state,angles,cabin,yaw,pitch,time){
 ctx.clearRect(0,0,w,h);
 const sc=projectScene(geometry(state,angles,cabin,time),w,h,yaw,pitch),eye=camera(w,h,yaw,pitch).eye;
 const shadow=[];for(let i=0;i<48;i++){const a=i*TAU/48;shadow.push(sc.project([1.40*Math.cos(a),-.01,2.50*Math.sin(a)]));}
 const path=pts=>{ctx.beginPath();pts.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));ctx.closePath();};
 path(shadow);ctx.fillStyle='#091016ba';ctx.fill();
 for(const face of sc.faces){if(face.ground)continue;path(face.points);ctx.fillStyle=lighting(face,eye);ctx.fill();ctx.strokeStyle=ctx.fillStyle;ctx.lineWidth=.4;ctx.stroke();}
}
function renderer(gl){
 const vs=`precision mediump float;attribute vec3 aPos,aNormal,aColor;attribute vec3 aMaterial;attribute float aPart;uniform vec3 uEye,uRight,uUp;uniform vec2 uDoors;uniform float uDistance,uSx,uSy,uHinge,uTime;varying vec3 vPos,vNormal,vColor,vMaterial;
 void main(){vec3 pos=aPos,n=aNormal;
 if(aPart>.5&&aPart<2.5){float side=aPart<1.5?-1.:1.;float angle=aPart<1.5?uDoors.x:-uDoors.y;float c=cos(angle),s=sin(angle);vec2 hinge=vec2(side*uHinge,.68);vec2 q=pos.xz-hinge;pos.xz=hinge+vec2(q.x*c+q.y*s,-q.x*s+q.y*c);n.xz=vec2(n.x*c+n.z*s,-n.x*s+n.z*c);}
 if(aPart>2.5&&aPart<4.5){float z=pos.z-.48;pos.z=.48-mod(-z+uTime*.44,1.3);}
 if(aPart>4.5){pos.y=1.04+(pos.y-1.04)*(.3+.7*(.5+.5*sin(uTime*3.+aPart)));}
 vec3 p=pos-vec3(0.,.78,0.);float d=uDistance-dot(p,uEye);gl_Position=vec4(dot(p,uRight)*uSx,dot(p,uUp)*uSy+.04*d,1.02222*d-.40444,d);vPos=pos;vNormal=n;vColor=aColor;vMaterial=aMaterial;}`;
 const fs=`precision mediump float;varying vec3 vPos,vNormal,vColor,vMaterial;uniform vec3 uEye;uniform float uLights;
 void main(){if(vMaterial.z>.5){float s=exp(-pow(vPos.x/1.32,4.)-pow(vPos.z/2.38,4.));float fade=1.-smoothstep(3.,6.,length(vPos.xz));vec3 floorColor=mix(vec3(.12,.175,.21),vec3(.025,.04,.052),s*.94);float radius=length(vPos.xz/vec2(1.,1.1));float ring=1.-smoothstep(.015,.035,abs(radius-2.85));float beam=exp(-pow((abs(vPos.x)-.69)/(.21+max(0.,vPos.z-2.32)*.22),2.))*smoothstep(2.25,2.6,vPos.z)*(1.-smoothstep(3.0,5.7,vPos.z));gl_FragColor=vec4(floorColor+ring*.075+vec3(.12,.25,.31)*beam*uLights,fade*.85);return;}
 vec3 N=normalize(vNormal),V=normalize(uEye*7.05+vec3(0.,.78,0.)-vPos);if(dot(N,V)<0.)N=-N;
 vec3 K=normalize(vec3(-.45,.84,.64)),F=normalize(vec3(.68,.40,-.46));float diff=.38+.68*max(0.,dot(N,K))+.29*max(0.,dot(N,F));
 float spec=vMaterial.x*(.27*pow(max(0.,dot(N,normalize(K+V))),24.)+.19*pow(1.-abs(dot(N,V)),3.));
 // Wide studio softbox reflection reveals curvature on glossy body surfaces.
 vec3 R=reflect(-V,N);float stripe=smoothstep(.35,.62,R.y)*(1.-smoothstep(.80,.99,R.y))*smoothstep(-.22,.08,R.z);
 vec3 col=vColor*diff+vec3(spec+vMaterial.x*stripe*.17)+vec3(vMaterial.y*.25);
 gl_FragColor=vec4(clamp(col,0.,1.),1.);}`;
 function shader(type,src){const s=gl.createShader(type);gl.shaderSource(s,src);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));return s;}
 const p=gl.createProgram();gl.attachShader(p,shader(gl.VERTEX_SHADER,vs));gl.attachShader(p,shader(gl.FRAGMENT_SHADER,fs));gl.linkProgram(p);if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p));
 const buf=gl.createBuffer(),attrs=['aPos','aNormal','aColor','aMaterial','aPart'].map(n=>gl.getAttribLocation(p,n));
 const uniforms=Object.fromEntries(['uEye','uRight','uUp','uDistance','uSx','uSy','uDoors','uHinge','uTime','uLights'].map(n=>[n,gl.getUniformLocation(p,n)]));
 let lastKey='',count=0;
 return {draw(w,h,state,angles,cabin,yaw,pitch,time){
   const interior=!!(state.left||state.right||angles.left>.025||angles.right>.025);
   const key=JSON.stringify([state.ac,state.playing,state.lights,cabin,interior]);
   gl.viewport(0,0,w,h);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);gl.enable(gl.DEPTH_TEST);
   gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);gl.useProgram(p);gl.bindBuffer(gl.ARRAY_BUFFER,buf);
   if(key!==lastKey){const data=flatten(geometry(state,{left:interior?1:0,right:0},cabin,0,true));gl.bufferData(gl.ARRAY_BUFFER,data,gl.DYNAMIC_DRAW);count=data.length/13;lastKey=key;}
   attrs.forEach((a,i)=>{gl.enableVertexAttribArray(a);gl.vertexAttribPointer(a,i===4?1:3,gl.FLOAT,false,52,i*12);});
   const c=camera(w,h,yaw,pitch);gl.uniform3fv(uniforms.uEye,c.eye);gl.uniform3fv(uniforms.uRight,c.right);gl.uniform3fv(uniforms.uUp,c.up);gl.uniform1f(uniforms.uDistance,c.distance);gl.uniform1f(uniforms.uSx,2*c.scale/w);gl.uniform1f(uniforms.uSy,2*c.scale/h);gl.uniform2f(uniforms.uDoors,angles.left||0,angles.right||0);gl.uniform1f(uniforms.uHinge,sidePoint(1,.68,.5)[0]);gl.uniform1f(uniforms.uTime,time%600);gl.uniform1f(uniforms.uLights,state.lights?1:0);
   gl.drawArrays(gl.TRIANGLES,0,count);
 }};
}
return {geometry,flatten,projectScene,draw,renderer,camera,lighting};
});
