'use strict';
// Separate synthetic LAN room, never proxies camera, microphone, or model APIs.
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {randomBytes,randomUUID,timingSafeEqual}=require('node:crypto');
const {Server}=require('socket.io');
const {DemoRegistry,DemoError,EARTH_RADIUS_M}=require('./demo-core');
const POSITIONS=Object.freeze({A:0,B:100,C:450,D:800});
const FILES=new Map([['/',['index.html','text/html; charset=utf-8']],['/lan.css',['lan.css','text/css; charset=utf-8']],['/lan.js',['lan.js','text/javascript; charset=utf-8']]]);
function privateIPv4(ip){
  if(typeof ip!=='string'||!/^(\d{1,3}\.){3}\d{1,3}$/.test(ip))return false;
  const [a,b,c,d]=ip.split('.').map(Number);
  if([a,b,c,d].some(x=>x>255))return false;
  return a===10||(a===172&&b>=16&&b<=31)||(a===192&&b===168);
}
function localAddresses(){
  return Object.entries(os.networkInterfaces()).flatMap(([name,items])=>(items||[])
    .filter(a=>a.family==='IPv4'&&!a.internal&&privateIPv4(a.address))
    .map(a=>({name,address:a.address})));
}
function chooseAddress(list,requested){
  if(requested){
    if(!privateIPv4(requested)||!list.some(a=>a.address===requested))throw Error('Choose a private IPv4 address assigned to this laptop.');
    return requested;
  }
  const wifi=list.filter(a=>/wi[\s-]?fi|wireless|wlan/i.test(a.name));
  if(wifi.length===1)return wifi[0].address;
  if(list.length===1)return list[0].address;
  throw Error('Could not uniquely identify Wi-Fi IPv4 address. Use --host with the address from the list.');
}
function matches(secret,value){
  if(typeof value!=='string'||value.length!==secret.length)return false;
  const a=Buffer.from(secret),b=Buffer.from(value);
  return a.length===b.length&&timingSafeEqual(a,b);
}
function createLanServer({host='127.0.0.1',code=randomBytes(12).toString('base64url'),registry=new DemoRegistry(),maxClients=8}={}){
  if(host!=='127.0.0.1'&&!privateIPv4(host))throw Error('Only a specific private interface is allowed.');
  if(typeof code!=='string'||!/^[A-Za-z0-9_-]{16,64}$/.test(code))throw Error('Invalid room code');
  const pending=new Map(),positions=new Map(),recentAuth=[];
  let io;
  const expectedHost=()=>host+':'+server.address()?.port;
  function allowed(req){
    return req.headers.host===expectedHost()&&
      (!req.headers.origin||req.headers.origin==='http://'+expectedHost())&&req.headers['sec-fetch-site']!=='cross-site';
  }
  function json(res,status,data){
    res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
    res.end(JSON.stringify(data));
  }
  const server=http.createServer((req,res)=>{
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('X-Frame-Options','DENY');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()');
    res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self' ws://"+expectedHost()+"; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
    res.setHeader('Cache-Control','no-store');
    if(!allowed(req))return json(res,403,{error:'Unexpected host or origin'});
    if(req.method==='GET'&&req.url==='/health')return json(res,200,{status:'healthy',mode:'synthetic-lan'});
    if(req.method!=='GET'||!FILES.has(req.url))return json(res,404,{error:'Not found'});
    const [file,type]=FILES.get(req.url);
    res.writeHead(200,{'Content-Type':type});
    const stream=fs.createReadStream(path.join(__dirname,'lan-ui',file));
    stream.on('error',()=>res.destroy());stream.pipe(res);
  });
  io=new Server(server,{
    allowRequest:(req,cb)=>cb(null,allowed(req)),
    cors:{origin:(origin,cb)=>cb(null,!origin||origin==='http://'+expectedHost())},
    maxHttpBufferSize:4096,connectTimeout:10000
  });
  io.use((socket,next)=>{
    const now=Date.now();
    while(recentAuth.length&&now-recentAuth[0]>60000)recentAuth.shift();
    if(recentAuth.length>=40)return next(new Error('Too many join attempts; wait a minute.'));
    recentAuth.push(now);
    if(!matches(code,socket.handshake.auth?.code))return next(new Error('Incorrect room code.'));
    if(io.sockets.sockets.size>=maxClients)return next(new Error('Room is full.'));
    next();
  });
  function prune(){
    registry.prune();
    for(const [id,p] of pending)if(Date.now()-p.time>30000)pending.delete(id);
    for(const id of positions.keys())if(!registry.sessions.has(id))positions.delete(id);
  }
  io.on('connection',socket=>{
    if(io.sockets.sockets.size>maxClients){socket.disconnect(true);return;}
    function handle(event,fn){
      socket.on(event,(payload,ack)=>{
        if(typeof ack!=='function')return;
        try{prune();ack(fn(payload));}
        catch(e){ack({ok:false,code:e instanceof DemoError?e.code:'invalid_request',error:e instanceof DemoError?e.message:'Invalid request'});}
      });
    }
    handle('join',p=>registry.register(socket.id,p));
    handle('position',p=>{
      if(!p||typeof p!=='object'||Array.isArray(p)||Object.keys(p).length!==1||typeof p.slot!=='string'||!Object.hasOwn(POSITIONS,p.slot))throw new DemoError('invalid_position','Choose a listed synthetic position.');
      const result=registry.updateLocation(socket.id,{latitude:POSITIONS[p.slot]/EARTH_RADIUS_M*180/Math.PI,longitude:0});
      positions.set(socket.id,p.slot);
      return {...result,slot:p.slot,offsetMeters:POSITIONS[p.slot]};
    });
    handle('test_alert',p=>{
      if(!p||typeof p!=='object'||Array.isArray(p)||Object.keys(p).length!==0)throw new DemoError('invalid_alert','Send an empty test request.');
      const {ack,deliveries}=registry.alert(socket.id,{type:'fatigue_demo',eventId:randomUUID()});
      if(deliveries.length){
        if(pending.size>=100)pending.delete(pending.keys().next().value);
        pending.set(ack.alertId,{source:socket.id,targets:new Set(deliveries.map(d=>d.socketId)),received:new Set(),time:Date.now()});
      }
      for(const d of deliveries)io.to(d.socketId).emit('nearby_alert',d.event);
      return ack;
    });
    handle('receipt',p=>{
      if(!p||typeof p!=='object'||Array.isArray(p)||Object.keys(p).length!==1||typeof p.alertId!=='string')throw new DemoError('invalid_receipt','Invalid receipt.');
      const row=pending.get(p.alertId);
      if(!row||!row.targets.has(socket.id)||!registry.sessions.has(socket.id))throw new DemoError('invalid_receipt','This socket did not receive that event.');
      if(row.received.has(socket.id))return {ok:true,duplicate:true};
      row.received.add(socket.id);
      io.to(row.source).emit('delivery_confirmed',{alertId:p.alertId,confirmed:row.received.size});
      return {ok:true};
    });
    socket.on('disconnect',()=>{
      registry.remove(socket.id);positions.delete(socket.id);
      for(const [id,row] of pending)if(row.source===socket.id)pending.delete(id);
    });
  });
  const timer=setInterval(prune,1000);timer.unref();
  return {server,code,registry,io,start(port=3002){return new Promise((resolve,reject)=>{
    server.once('error',reject);server.listen(port,host,()=>{server.removeListener('error',reject);resolve(server.address().port);});
  });},close(){clearInterval(timer);return new Promise(resolve=>io.close(resolve));}};
}
if(require.main===module){
  const list=localAddresses(),args=process.argv.slice(2);
  if(args.includes('--list')){console.table(list);process.exit(0);}
  const index=args.indexOf('--host'),requested=index>=0?args[index+1]:undefined;
  try{
    if(index>=0&&!requested)throw Error('Supply an IPv4 address after --host.');
    const host=chooseAddress(list,requested),room=createLanServer({host});
    room.start().then(port=>{
      console.log('\nDRIVESENSE | PRIVATE WI-FI SIMULATION');
      console.log('Open on both laptops: http://'+host+':'+port+'/');
      console.log('Temporary room code: '+room.code);
      console.log('Share the link and code only with your test partner. HTTP is not encrypted.');
      console.log('Synthetic positions only; never expose this port to the public internet.');
      console.log('Press Ctrl+C to close the room.\n');
    }).catch(e=>{console.error(e.message);room.close();process.exitCode=1;});
    for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>room.close());
  }catch(e){console.error(e.message);console.table(list);process.exitCode=1;}
}
module.exports={createLanServer,chooseAddress,privateIPv4,POSITIONS};
