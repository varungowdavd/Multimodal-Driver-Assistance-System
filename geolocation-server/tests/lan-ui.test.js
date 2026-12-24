'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {EventEmitter}=require('node:events');
const source=fs.readFileSync(path.join(__dirname,'../lan-ui/lan.js'),'utf8');
const tick=()=>new Promise(r=>setImmediate(r));
function setup(){
  const nodes=new Map(),sent=[];
  function node(id){if(!nodes.has(id)){const el={value:'',checked:false,disabled:false,dataset:{},classList:{toggle(){}},children:[],events:{},textContent:'',
    addEventListener(name,fn){this.events[name]=fn;},querySelector(){return null;},prepend(ch){this.children.unshift(ch);},append(...ch){this.children.push(...ch);},
    replaceChildren(){this.children=[];},get lastChild(){return this.children.at(-1);}};nodes.set(id,el);}return nodes.get(id);}
  node('code').value='some-random-code';node('consent').checked=true;node('position').value='B';
  const socket=new EventEmitter();
  socket.timeout=()=>({emit:(name,data,cb)=>{sent.push({name,data});cb(null,name==='test_alert'?{ok:true,matchedSessions:1,alertId:'demo-123'}:{ok:true});}});
  socket.connect=()=>{socket.connected=true;socket.emit('connect');};socket.disconnect=()=>{socket.connected=false;socket.emit('disconnect');};
  const context=vm.createContext({document:{getElementById:node,querySelectorAll:()=>[],createElement:()=>node(Symbol())},io:()=>socket,
    setInterval:()=>1,clearInterval(){},Date,console});
  vm.runInContext(source,context);
  return {node,socket,sent};
}
test('join registers consent and position, receives alert and acknowledges it',async()=>{
  const f=setup();f.node('joinForm').events.submit({preventDefault(){}});await tick();
  assert.equal(f.sent[0].name,'join');assert.equal(f.sent[0].data.consent,true);
  assert.equal(f.sent[1].name,'position');assert.equal(f.sent[1].data.slot,'B');
  assert.equal(f.node('connection').textContent,'Room connected');
  f.socket.emit('nearby_alert',{simulated:true,distanceMeters:100,alertId:'event1'});await tick();
  assert.equal(f.node('received').textContent,1);assert.equal(f.sent.at(-1).name,'receipt');
  assert.equal(f.sent.at(-1).data.alertId,'event1');
});
test('sender shows matched and confirmed separately',async()=>{
  const f=setup();f.node('joinForm').events.submit({preventDefault(){}});await tick();
  await f.node('send').events.click();
  assert.equal(f.node('matched').textContent,1);assert.equal(f.node('confirmed').textContent,0);
  f.socket.emit('delivery_confirmed',{alertId:'demo-123',confirmed:1});
  assert.equal(f.node('confirmed').textContent,1);
  f.node('leave').events.click();assert.equal(f.node('connection').textContent,'Disconnected');
});
