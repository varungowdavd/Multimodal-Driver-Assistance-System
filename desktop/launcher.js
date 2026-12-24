'use strict';
const path=require('node:path');
const fs=require('node:fs');
const net=require('node:net');
const {spawn}=require('node:child_process');

const SERVICES=[
  {name:'Fatigue',folder:'yolo-model-server',port:8001,expected:'DriveSense fatigue detection'},
  {name:'Voice',folder:'voice-command-server',port:8002,expected:'DriveSense voice intelligence'},
  {name:'Facial features',folder:'driver-monitoring',port:8003,expected:'DriveSense facial features',script:'feature_server.py'},
];
function config(root,service,platform=process.platform) {
  const cwd=path.join(root,service.folder);
  return {cwd,python:path.join(cwd,'.venv',...(platform==='win32'?['Scripts','python.exe']:['bin','python'])),
    args:service.script?[service.script,'--port',String(service.port)]:['-m','uvicorn','app:app','--host','127.0.0.1','--port',String(service.port)]};
}
function occupied(port){
  return new Promise(resolve=>{
    const socket=net.createConnection({host:'127.0.0.1',port});
    let done=false;
    const finish=value=>{if(done)return;done=true;socket.destroy();resolve(value);};
    socket.setTimeout(1200);socket.once('connect',()=>finish(true));socket.once('timeout',()=>finish(true));socket.once('error',()=>finish(false));
  });
}
async function existingService(service){
  if(!await occupied(service.port))return false;
  try{
    const response=await fetch('http://127.0.0.1:'+service.port+'/',{signal:AbortSignal.timeout(2000)});
    const data=await response.json();
    if(response.ok&&data.service===service.expected){
      const health=await fetch('http://127.0.0.1:'+service.port+'/health',{signal:AbortSignal.timeout(2000)});
      const status=await health.json();
      if(health.ok&&status.status==='healthy')return true;
    }
  }catch{}
  // Do not stop or replace a process occupying a local port.
  throw new Error(service.name+' port '+service.port+' is occupied by an unverified or unhealthy service. Check that service in its own terminal; DriveSense will not stop it.');
}
function createLauncher(root,{write=()=>{},spawnProcess=spawn,exists=fs.existsSync,checkExisting=existingService}={}){
  const owned=new Set();let stopping=false,startPromise=null;
  return {
    owned,
    start(){
      if(startPromise)return startPromise;
      if(stopping)return Promise.resolve(SERVICES.map(s=>({service:s.name,status:"cancelled"})));
      startPromise=Promise.all(SERVICES.map(async service=>{
        try{
          const existsAlready=await checkExisting(service);
          if(stopping)return {service:service.name,status:'cancelled'};
          if(existsAlready)return {service:service.name,status:'reused'};
          const spec=config(root,service);
          if(!exists(spec.python))throw new Error('Python virtual environment missing at '+spec.python);
          const child=spawnProcess(spec.python,spec.args,{cwd:spec.cwd,windowsHide:true,stdio:['ignore','pipe','pipe'],shell:false});
          owned.add(child);
          child.stdout?.on('data',data=>write(service.name+': '+String(data)));
          child.stderr?.on('data',data=>write(service.name+': '+String(data)));
          child.once('error',err=>{owned.delete(child);write(service.name+' could not start: '+err.message);});
          child.once('exit',code=>{owned.delete(child);write(service.name+' exited ('+code+')');});
          return {service:service.name,status:'starting'};
        }catch(error){write(error.message);return {service:service.name,status:'unavailable',error:error.message};}
      }));
      return startPromise;
    },
    stop(){
      stopping=true;
      for(const child of owned){try{child.kill();}catch{}}
      owned.clear();
    }
  };
}
module.exports={SERVICES,config,existingService,createLauncher};
