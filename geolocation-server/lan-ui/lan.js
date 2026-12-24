'use strict';
const $=id=>document.getElementById(id),offsets={A:0,B:100,C:450,D:800};
let socket=null,ready=false,heartbeat=null,activeAlert=null,received=0,cooldownUntil=0,positionVersion=0;
const receipts=new Set(),confirmedCounts=new Map();
const text=(id,value)=>{$(id).textContent=value;};
function log(title,detail,kind=''){
  const box=$('events');box.querySelector('p.hint')?.remove();
  const row=document.createElement('div');row.className='event '+kind;
  const heading=document.createElement('strong');heading.textContent=title;
  const info=document.createElement('p');info.textContent=detail;
  const time=document.createElement('time');time.textContent=new Date().toLocaleTimeString();
  row.append(heading,info,time);box.prepend(row);
  while(box.children.length>50)box.lastChild.remove();
}
function controls(){
  $('join').disabled=!!socket;$('code').disabled=!!socket;$('consent').disabled=!!socket;$('leave').disabled=!socket;
  $('send').disabled=!ready||Date.now()<cooldownUntil;
  $('connection').classList.toggle('online',ready);text('connection',ready?'Room connected':socket?'Connecting':'Disconnected');
  const seconds=Math.max(0,Math.ceil((cooldownUntil-Date.now())/1000));text('cooldown',seconds?'Next test in '+seconds+' s':'');
}
function renderPosition(){
  const slot=$('position').value;
  document.querySelectorAll('.point').forEach(p=>p.classList.toggle('selected',ready&&p.dataset.slot===slot));
  $('range').dataset.slot=slot;$('range').classList.toggle('active',ready);
  text('self',ready?'You: '+slot+' · '+offsets[slot]+' m':'Not joined');
}
function emit(s,event,payload){
  return new Promise((resolve,reject)=>s.timeout(3500).emit(event,payload,(err,r)=>err?reject(Error('Server response timed out')):r?.ok?resolve(r):reject(Error(r?.error||'Request rejected'))));
}
async function sendPosition(s){
  if(s!==socket||!s.connected)return;
  const version=++positionVersion,slot=$('position').value;
  try{
    await emit(s,'position',{slot});
    if(s!==socket||version!==positionVersion)return;
    ready=true;text('status','Synthetic position refreshed. No GPS is collected.');renderPosition();controls();
  }catch(err){
    if(s!==socket||version!==positionVersion)return;
    ready=false;renderPosition();controls();text('status',err.message);
  }
}
function close(reason){
  clearInterval(heartbeat);heartbeat=null;
  const s=socket;socket=null;ready=false;positionVersion++;cooldownUntil=0;activeAlert=null;receipts.clear();confirmedCounts.clear();
  s?.disconnect();received=0;text('received',0);text('distance','No incoming test alert');text('matched','—');text('confirmed','—');renderPosition();controls();text('status',reason);
}
$('joinForm').addEventListener('submit',e=>{
  e.preventDefault();if(socket||!$('consent').checked)return;
  const s=io({auth:{code:$('code').value.trim()},reconnection:false,timeout:5000,autoConnect:false});
  socket=s;controls();text('status','Connecting to the private room…');
  s.on('connect_error',err=>{if(s===socket){log('Join failed',err.message);close(err.message);}});
  s.on('disconnect',()=>{if(s===socket){log('Disconnected','Room connection ended.');close('Connection ended. Join again to continue.');}});
  s.on('connect',async()=>{
    try{
      await emit(s,'join',{simulation:true,consent:true});
      if(s!==socket)return;
      $('code').value='';
      await sendPosition(s);if(s!==socket)return;
      log('Joined room','Synthetic test session registered.');
      heartbeat=setInterval(()=>sendPosition(s),5000);
    }catch(err){if(s===socket)close(err.message);}
  });
  s.on('nearby_alert',async event=>{
    if(s!==socket||event?.simulated!==true||typeof event.alertId!=='string'||!Number.isFinite(event.distanceMeters)||event.distanceMeters<0||event.distanceMeters>500)return;
    if(!receipts.has(event.alertId)){
      if(receipts.size>=100)receipts.delete(receipts.values().next().value);
      receipts.add(event.alertId);received++;text('received',received);
      text('distance',event.distanceMeters+' m simulated distance');
      log('Nearby test alert received','Distance '+event.distanceMeters+' m · '+event.alertId.slice(0,8),'incoming');
    }
    try{await emit(s,'receipt',{alertId:event.alertId});}catch{log('Receipt not confirmed','The sender may not see this acknowledgement.');}
  });
  s.on('delivery_confirmed',event=>{
    if(s!==socket||typeof event?.alertId!=='string'||!Number.isInteger(event.confirmed))return;
    if(confirmedCounts.size>100)confirmedCounts.delete(confirmedCounts.keys().next().value);
    confirmedCounts.set(event.alertId,event.confirmed);
    if(activeAlert===event.alertId)text('confirmed',event.confirmed);
    log('Peer confirmed receipt','Alert '+event.alertId.slice(0,8)+' · '+event.confirmed+' receiving browser(s)','confirmed');
  });
  s.connect();
});
$('position').addEventListener('change',()=>{
  if(socket?.connected){ready=false;controls();renderPosition();sendPosition(socket);}
});
$('leave').addEventListener('click',()=>{log('Left room','Location session removed.');close('Disconnected.');});
$('send').addEventListener('click',async()=>{
  if(!ready||!socket||Date.now()<cooldownUntil)return;
  const s=socket;cooldownUntil=Date.now()+20000;controls();
  try{
    const r=await emit(s,'test_alert',{});if(s!==socket)return;
    activeAlert=r.alertId;text('matched',r.matchedSessions);text('confirmed',confirmedCounts.get(r.alertId)||0);
    log('Simulated alert sent',r.matchedSessions+' session(s) within range · '+r.alertId.slice(0,8));
  }catch(err){if(s===socket){log('Test request rejected',err.message);text('status',err.message);}}
});
$('clear').addEventListener('click',()=>{$('events').replaceChildren();text('received',received=0);text('distance','No incoming test alert');});
setInterval(controls,250);controls();renderPosition();
