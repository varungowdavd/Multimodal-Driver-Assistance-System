'use strict';
const $ = id => document.getElementById(id);
const set = (id, value) => { $(id).textContent = value; };
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const errorMessage = error => error?.message || String(error);
const healthState = { fatigue: false, voice: false, geo: false, features:false };
let healthBusy = false;

async function request(url, { timeout = 15000, signal, ...options } = {}) {
  const deadline=AbortSignal.timeout(timeout);
  const response = await fetch(url, { ...options, signal:signal?AbortSignal.any([signal,deadline]):deadline });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof body.detail === 'string' ? body.detail : 'Request failed (' + response.status + ')');
  return body;
}
const jsonPost = (url, body, timeout) => request(url, { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify(body), timeout });
const upload = (url, file, name, timeout, fields = {}, signal) => {
  const form = new FormData(); form.append('file', file, name);
  for(const [key,value] of Object.entries(fields))form.append(key,value);
  return request(url, { method:'POST', body:form, timeout, signal });
};

const eventHistory=[];
function log(title, description, level = '') {
  eventHistory.unshift({timestamp:new Date().toISOString(),type:level||'info',event:String(title),detail:String(description)});
  if(eventHistory.length>60)eventHistory.pop();
  const list = $('events');
  list.querySelector('.log-empty')?.remove();
  const row = document.createElement('div'); row.className = 'log-item';
  const dot = document.createElement('i'); dot.className = 'log-dot ' + level;
  const copy = document.createElement('div'); copy.className = 'log-copy';
  const heading = document.createElement('strong'); heading.textContent = title;
  const details = document.createElement('p'); details.textContent = description;
  const time = document.createElement('span'); time.className = 'log-time'; time.textContent = new Date().toLocaleTimeString([], {hour:'2-digit',minute:'2-digit',second:'2-digit'});
  copy.append(heading, details); row.append(dot, copy, time); list.prepend(row);
  while (list.children.length > 60) list.lastElementChild.remove();
}
$('clearEvents').addEventListener('click', () => {
  eventHistory.length=0;
  $('events').replaceChildren();
  const empty = document.createElement('div'); empty.className = 'log-empty'; empty.textContent = 'Activity log cleared.'; $('events').append(empty);
});
function csvCell(value){
  let v=String(value??'');if(/^\s*[=+@-]|^[\t\r\n]/.test(v))v="'"+v;
  return '"'+v.replaceAll('"','""')+'"';
}
$('downloadLog').addEventListener('click',()=>{
  const rows=[['timestamp','type','event','detail'],...eventHistory.map(e=>[e.timestamp,e.type,e.event,e.detail])];
  const blob=new Blob([rows.map(r=>r.map(csvCell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'});
  const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='drivesense-session-events.csv';
  a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
});
function serviceBadge(name, online) {
  healthState[name] = online;
  const badge = $(name + 'Health'); badge.dataset.state = online ? 'online' : 'offline'; badge.textContent = online ? 'Online' : 'Unavailable';
}
async function refreshHealth() {
  if (healthBusy) return;
  healthBusy = true; $('refresh').disabled = true;
  const list = [['fatigue','/api/fatigue/health'], ['voice','/api/voice/health'], ['geo','/health'], ['features','/api/features/health']];
  await Promise.all(list.map(async ([name, url]) => {
    try { const result = await request(url,{timeout:5000}); serviceBadge(name, result.status === 'healthy'); }
    catch { serviceBadge(name, false); }
  }));
  const count = Object.values(healthState).filter(Boolean).length;
  set('onlineCount', count); set('availabilityText', count === 4 ? 'All local services reachable' : (4-count) + ' service(s) unavailable');
  healthBusy = false; $('refresh').disabled = false;
}
$('refresh').addEventListener('click', refreshHealth);
refreshHealth(); setInterval(refreshHealth, 15000);
// Each camera run owns one server-side temporal session. No client-side fatigue
// inference, no automatic activation on page load, no saved media.
let cameraRun = null, cameraClosing = false, lastObservationAt = 0;
function cameraState(state, note, streak = 0) {
  const normalized = ['awake','drowsy','unknown','inactive'].includes(state) ? state : 'unknown';
  const title = {awake:'Awake observed',drowsy:'Drowsy observed',unknown:'Unknown',inactive:'Inactive'}[normalized];
  for (const id of ['monitorState','summaryState']) {
    $(id).className = 'state-' + normalized;
    set(id,title);
  }
  set('summaryStateNote', note);
  set('streakValue', Math.max(0, Math.min(3, streak)) + ' / 3');
  document.querySelectorAll('.streak i').forEach((bar,i) => bar.classList.toggle('on',i<streak));
}
function stopTracks(stream) { stream?.getTracks().forEach(track => track.stop()); }
function resetCameraUI() {
  const video = $('camera'); video.pause(); video.srcObject = null; video.hidden = true;
  const overlay = $('overlay'); overlay.getContext('2d').clearRect(0,0,overlay.width,overlay.height); overlay.hidden = true;
  $('cameraPlaceholder').hidden = false; set('cameraBadge','OFFLINE'); set('frameLabel','No frames');
  cameraState('inactive','Camera is off'); set('summaryLatency','—'); lastObservationAt = 0;
  alertPolicy.reset();updateWarning();clearLabUI('Monitoring stopped.');showOrientation(null,false);$('adaptiveWarning').checked=false;showEvidenceFusion(null);
}
async function cleanupCamera(run, message) {
  if (!run || run.closed) return;
  run.closed = true; cameraClosing = true; stopTracks(run.stream);
  window.DriveSenseAnalyticsPanel.finish(run.analytics,message==='Camera disconnected.'?'disconnected':message?'error':'stopped');
  if (cameraRun === run) { cameraRun = null; resetCameraUI(); }
  $('startCamera').disabled = true; $('stopCamera').disabled = true;
  set('cameraHint',message || 'Stopping camera session…');
  try { await run.pending; } catch {}
  try { await run.labPromise; } catch {}
  if (run.session) {
    try { await request('/api/fatigue/monitor/sessions/' + run.session, {method:'DELETE',timeout:10000}); }
    catch { /* Backend session expires if deletion fails. */ }
  }
  cameraClosing = false; $('startCamera').disabled = false;
  set('cameraHint',message || 'Camera stopped. No frames are being submitted.');
}
async function startCamera() {
  if (cameraRun || cameraClosing) return;
  if (!navigator.mediaDevices?.getUserMedia) return set('cameraHint','Camera access requires the local browser address and permission.');
  const run = {stream:null,session:null,closed:false,pending:null,sequence:0,lab:null,labPromise:null};
  alertPolicy.reset();armSound();
  cameraRun = run; $('startCamera').disabled = true; $('stopCamera').disabled = false;
  set('cameraHint','Checking the model and requesting webcam permission…');
  try {
    const health = await request('/api/fatigue/health',{timeout:5000});
    const classes = Object.entries(health.classes || {});
    const awake = classes.filter(([,name]) => String(name).trim().toLowerCase() === 'awake').map(([id]) => Number(id));
    const drowsy = classes.filter(([,name]) => String(name).trim().toLowerCase() === 'drowsy').map(([id]) => Number(id));
    if (!awake.length || !drowsy.length) throw new Error('Expected awake and drowsy classes in model health. Review labels first.');
    if (run.closed) return;
    const stream = await navigator.mediaDevices.getUserMedia({video:{width:{ideal:640},height:{ideal:360}},audio:false});
    if (run.closed) { stopTracks(stream); return; }
    run.stream = stream;
    stream.getVideoTracks().forEach(track => track.addEventListener('ended', () => { if (!run.closed) cleanupCamera(run,'Camera disconnected.'); }));
    const video = $('camera'); video.srcObject = stream; video.hidden = false; $('cameraPlaceholder').hidden = true;
    await video.play(); if (run.closed) return;
    run.pending = jsonPost('/api/fatigue/monitor/sessions',{awake_class_ids:awake,drowsy_class_ids:drowsy,min_confidence:0.6},15000)
      .then(session => {run.session = session.session_id;});
    await run.pending; if (run.closed) return;
    $('overlay').hidden = false; set('cameraBadge','LIVE'); cameraState('unknown','Waiting for model evidence');
    set('cameraHint','Camera active. Model observations are experimental; use only at rest.');
    run.analytics=window.DriveSenseAnalyticsPanel.start();
    warningCycles=0;set('warningCount',0);
    log('Camera started','Local temporal monitoring session opened.');
    run.fusion={sample:null};run.lab=newLab();showEvidenceFusion(fusionView(run,performance.now()));showOrientation(run.lab.orientation.snapshot(),$('featureEnabled').checked);run.labPromise=featureLoop(run);
    await monitorLoop(run);
  } catch (error) {
    if (!run.closed) {
      log('Camera unavailable',errorMessage(error),'error');
      await cleanupCamera(run,errorMessage(error));
    }
  }
}
function jpeg(canvas) { return new Promise((resolve,reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Could not prepare frame')),'image/jpeg',0.76)); }
// One consented video feed, sampled independently of the existing YOLO loop.
// Both paths reuse exactly the same JPEG whenever a fresh landmark frame is available.
const F=DriveSenseFeatures;
const O=DriveSenseOrientation;
const M=DriveSenseFusion;
function newLab(){return {orientation:new O.Monitor(),orientationGeneration:0,tracker:new F.Tracker(),latest:null,pair:null,history:[],epoch:0,lastUsed:-Infinity,lastSample:null};}
function fusionView(run,now){
  const lab=run?.lab,orientation=lab?.orientation.snapshot();
  return M.evaluate(run?.fusion?.sample,now,{
    active:!!run&&!run.closed&&!!run.fusion,warning:alertPolicy.isActive(now),
    features:$('featureEnabled').checked&&healthState.features&&!!lab?.latest,
    epoch:lab?.epoch,version:lab?.tracker.version,orientationGeneration:lab?.orientationGeneration,
    reference:orientation?.hasReference===true&&['neutral','deviation','sustained'].includes(orientation.state),
    optIn:$('adaptiveWarning').checked
  });
}
function showEvidenceFusion(view){
  const v=view||M.evaluate(null,0,{active:false});
  const change=(id,value)=>{const s=String(value);if($(id).textContent!==s)set(id,s);};
  $('evidenceFusion').dataset.tone=v.tone;
  change('evidenceTitle',v.title);change('evidenceMessage',v.message);
  change('evidenceFrame',v.related?'Same frame · '+(v.pairAge/1000).toFixed(1)+' s old':v.active?'No fresh exact pair':'Waiting for session');
  change('evidenceYOLO',v.base==='drowsy'?'Drowsy observed':v.base==='awake'?'Awake observed':'Unknown');
  change('evidenceEAR',v.related?'EAR '+v.ear.toFixed(3):'Unavailable');
  change('evidenceEARDetail',v.related?v.closure.toFixed(2)+' s sampled closure':'Fresh associated frame required');
  change('evidencePose',({neutral:'Within reference',deviation:'Deviation candidate',sustained:'Sustained deviation',unknown:'Unknown'})[v.orientation]);
  change('evidenceCadence',v.adaptive?'Adaptive · 2 s':v.warning?'Standard · 3 s':'Standby');
  $('adaptiveWarning').disabled=!v.active;
}
$('adaptiveWarning').addEventListener('change',()=>{if(cameraRun?.fusion)updateWarning();});
function showOrientation(view,enabled){
  const labels={idle:'Reference required',calibrating:'Calibrating',neutral:'Within reference',deviation:'Deviation candidate',sustained:'Sustained deviation',unknown:'Unknown'};
  const state=enabled?(view?.state||'idle'):'inactive';
  $('orientationPanel').dataset.state=state;
  set('orientationState',enabled?labels[state]:'Inactive');
  set('orientationReason',enabled?(view?.reason||'Calibrate to begin.'):'Start monitoring with facial analysis enabled.');
  set('orientationAngle',enabled&&Number.isFinite(view?.angle)?view.angle.toFixed(1)+'°':'—');
  set('orientationDuration',enabled&&view&&['deviation','sustained'].includes(view.state)?(view.durationMs/1000).toFixed(1)+' s':'—');
  set('orientationEpisodes',view?view.episodes:'—');
  $('orientationGauge').style.width=enabled&&Number.isFinite(view?.angle)?Math.min(100,view.angle/60*100)+'%':'0%';
  $('orientationGaugeTrack').setAttribute('aria-label',enabled&&Number.isFinite(view?.angle)?'Relative rotation '+view.angle.toFixed(1)+' degrees':'No orientation measurement');
  $('orientationProgress').style.width=enabled&&view?Math.round(view.progress*100)+'%':'0%';
  set('orientationProgressText',enabled&&view?.hasReference?'Reference ready':enabled&&view?.calibrating?Math.round(view.progress*100)+'% calibrated':'No reference');
  $('calibrateOrientation').disabled=!enabled||!!view?.calibrating;
  $('resetOrientation').disabled=!enabled||!(view?.hasReference||view?.calibrating);
}
$('calibrateOrientation').addEventListener('click',()=>{
  const monitor=cameraRun?.lab?.orientation;
  if(monitor&&$('featureEnabled').checked&&!cameraRun.closed){cameraRun.lab.orientationGeneration++;monitor.begin(performance.now());showOrientation(monitor.snapshot(),true);}
});
$('resetOrientation').addEventListener('click',()=>{
  const monitor=cameraRun?.lab?.orientation;
  if(monitor&&$('featureEnabled').checked&&!cameraRun.closed){cameraRun.lab.orientationGeneration++;monitor.reset();showOrientation(monitor.snapshot(),true);}
});
function textMetric(id,value,digits=2){set(id,Number.isFinite(value)?value.toFixed(digits):'—');}
function showPair(value){
  const labels={unknown:'Unknown',aligned_open:'Aligned open',aligned_closure:'Aligned closure',mixed:'Mixed evidence'};
  $('fusionResult').dataset.state=value.state;
  set('fusionState',labels[value.state]||'Unknown');set('fusionReason',value.reason);
  set('fusionPair',value.label?'YOLO '+value.label+' · '+Math.round(value.confidence*100)+'% · paired EAR '+value.ear.toFixed(3)+' · closure '+value.closure.toFixed(2)+'s':'—');
}
function chart(history,now){
  const canvas=$('featureChart'),rect=canvas.getBoundingClientRect();
  const w=Math.max(1,rect.width),h=Math.max(1,rect.height),ratio=Math.min(2,devicePixelRatio||1);
  canvas.width=Math.round(w*ratio);canvas.height=Math.round(h*ratio);
  const ctx=canvas.getContext('2d');ctx.setTransform(ratio,0,0,ratio,0,0);
  const left=31,top=10,pw=Math.max(1,w-left-8),ph=Math.max(1,h-top-15);
  const values=history.flatMap(d=>d.metrics?[d.metrics.ear,d.metrics.mar]:[]);
  const max=Math.max(1,Math.ceil(Math.max(0,...values)*2)/2);
  ctx.font='10px Segoe UI,sans-serif';ctx.lineWidth=1;
  for(let i=0;i<=4;i++){
    const y=top+i*ph/4;ctx.strokeStyle='#ffffff16';ctx.beginPath();ctx.moveTo(left,y);ctx.lineTo(w-5,y);ctx.stroke();
    ctx.fillStyle='#a6b8cf';ctx.fillText((max*(1-i/4)).toFixed(2),0,y+3);
  }
  for(const [key,color] of [['ear','#69b8ff'],['mar','#c99dff']]){
    ctx.strokeStyle=color;ctx.lineWidth=2;ctx.beginPath();let previous=null;
    for(const p of history){
      if(!p.metrics||now-p.time>30000||p.time>now){previous=null;continue;}
      const x=left+pw*(1-(now-p.time)/30000),y=top+ph*(1-Math.min(max,p.metrics[key])/max);
      if(previous===null||p.time-previous>500)ctx.moveTo(x,y);else ctx.lineTo(x,y);
      previous=p.time;
    }ctx.stroke();
  }
}
function clearLabUI(reason){
  for(const id of ['earValue','marValue','blinkValue','mouthCount','poseValue'])set(id,'—');
  set('eyeDuration','Closure —');set('mouthDuration','Opening —');set('featureCadence','No observations');
  showPair({state:'unknown',reason});set('featureHint',reason);chart([],performance.now());
}
function resetLab(run,reason){
  if(!run?.lab)return;
  const lab=run.lab;lab.epoch++;lab.tracker=new F.Tracker();lab.latest=null;lab.pair=null;lab.history=[];lab.lastSample=null;
  lab.orientationGeneration++;lab.orientation.reset(reason);showOrientation(lab.orientation.snapshot(),$('featureEnabled').checked);
  clearLabUI(reason);
}
function showFeatures(lab,metrics,time,reason){
  if(!metrics){
    for(const id of ['earValue','marValue','blinkValue','mouthCount','poseValue'])set(id,'—');
    set('eyeDuration','Closure —');set('mouthDuration','Opening —');set('featureCadence','No usable face');
  }else{
    textMetric('earValue',metrics.ear,3);textMetric('marValue',metrics.mar,3);
    set('eyeDuration','Closure '+metrics.eyeSeconds.toFixed(2)+' s');set('mouthDuration','Opening '+metrics.mouthSeconds.toFixed(2)+' s');
    set('blinkValue',metrics.blinkCount);set('mouthCount',metrics.mouthCount);
    set('poseValue',metrics.pose?metrics.pose.map(x=>x.toFixed(1)+'°').join(' / '):'—');
    const interval=lab.lastSample===null?null:time-lab.lastSample;
    set('featureCadence',interval>0?(1000/interval).toFixed(1)+' samples/s · approximate':'Sampling');
  }
  lab.lastSample=time;
  lab.history.push({time,metrics});lab.history=lab.history.filter(d=>time-d.time<=30000).slice(-250);
  chart(lab.history,performance.now());set('featureHint',reason);
}
async function featureLoop(run){
  const video=$('camera'),canvas=document.createElement('canvas'),lab=run.lab;
  while(!run.closed){
    if(!$('featureEnabled').checked||!healthState.features||!video.videoWidth){await wait(450);continue;}
    const epoch=lab.epoch,time=performance.now();
    canvas.width=640;canvas.height=Math.max(1,Math.round(video.videoHeight*640/video.videoWidth));
    canvas.getContext('2d').drawImage(video,0,0,canvas.width,canvas.height);
    let raw,blob,metrics=null,reason;
    try{
      blob=await jpeg(canvas);if(run.closed||epoch!==lab.epoch)continue;
      raw=await request('/api/features/observe',{method:'POST',headers:{'Content-Type':'image/jpeg'},body:blob,timeout:3000});
      if(run.closed||epoch!==lab.epoch)continue;
      const f=F.validate(raw,canvas.width,canvas.height);
      // Do not count durations or produce pairs from excessively old samples.
      metrics=lab.tracker.observe(time,performance.now()-time<=F.MAX_LIVE_AGE?f:null);
      reason=metrics?'Local facial observations; sampled counts are experimental.':raw.face_count>1?'Multiple faces: measurements unavailable.':'No usable fresh face observation.';
    }catch{
      if(run.closed||epoch!==lab.epoch)continue;
      lab.tracker.observe(time,null);reason='Feature API unavailable; original YOLO monitoring continues.';
    }
    if(run.closed||epoch!==lab.epoch)continue;
    if(metrics){
      lab.latest={time,blob,width:canvas.width,height:canvas.height,metrics,version:lab.tracker.version,epoch};
    }else{
      lab.latest=null;lab.pair=null;showPair({state:'unknown',reason});
    }
    showFeatures(lab,metrics,time,reason);
    const orientation=lab.orientation.observe(time,performance.now(),metrics?.pose??null);
    if(metrics&&lab.latest?.time===time&&['neutral','deviation'].includes(orientation.sample)&&orientation.view.hasReference){
      lab.latest.orientation={state:orientation.view.state,generation:lab.orientationGeneration};
    }
    run.analytics?.orientation(orientation.sample,orientation.event,performance.now());
    if(orientation.event)log('Head-orientation deviation','Sustained reference-pose deviation observed. Experimental orientation evidence only.','warn');
    showOrientation(orientation.view,true);
    await wait(Math.max(50,(metrics?200:500)-(performance.now()-time)));
  }
}
$('featureEnabled').addEventListener('change',()=>{
  if(cameraRun?.lab)resetLab(cameraRun,$('featureEnabled').checked?'Waiting for facial observations.':'Facial analysis disabled.');
  else {clearLabUI($('featureEnabled').checked?'Start monitoring to collect features.':'Facial analysis disabled.');showOrientation(null,false);}
});
function reusablePair(run){
  const lab=run.lab,p=lab?.latest;
  if(!p||!$('featureEnabled').checked||p.epoch!==lab.epoch||p.time<=lab.lastUsed||performance.now()-p.time>500)return null;
  lab.lastUsed=p.time;return p;
}
setInterval(()=>{
  const lab=cameraRun?.lab;if(!lab)return;
  const now=performance.now();
  if($('featureEnabled').checked)showOrientation(lab.orientation.tick(now),true);
  if(lab.pair&&(now-lab.pair.time>F.MAX_PAIR_AGE||lab.pair.version!==lab.tracker.version||lab.pair.epoch!==lab.epoch)){
    lab.pair=null;showPair({state:'unknown',reason:'Paired evidence expired or continuity was lost.'});
  }
  if(lab.latest&&now-lab.latest.time>F.MAX_LIVE_AGE){
    lab.latest=null;lab.pair=null;lab.tracker.observe(now,null);clearLabUI('Facial observation expired.');chart(lab.history,now);
  }
},350);
function drawDetections(result, width, height) {
  const overlay = $('overlay'); overlay.width = width; overlay.height = height;
  const ctx = overlay.getContext('2d'); ctx.clearRect(0,0,width,height);
  const scaleX = width/(result.image_shape?.width || width), scaleY = height/(result.image_shape?.height || height);
  for (const d of result.detections || []) {
    if (d.confidence < 0.6 || !d.bbox) continue;
    const {x1,y1,x2,y2} = d.bbox, x=x1*scaleX,y=y1*scaleY,w=(x2-x1)*scaleX,h=(y2-y1)*scaleY;
    if (![x,y,w,h].every(Number.isFinite)) continue;
    ctx.strokeStyle = String(d.class_name).toLowerCase() === 'drowsy' ? '#ffc477' : '#5eead4';
    ctx.lineWidth = 2; ctx.strokeRect(x,y,w,h);
    const label = String(d.class_name) + ' ' + Math.round(d.confidence*100) + '%';
    ctx.font='14px sans-serif'; ctx.fillStyle='#071520'; ctx.fillRect(x,Math.max(0,y-20),ctx.measureText(label).width+10,20);
    ctx.fillStyle=ctx.strokeStyle; ctx.fillText(label,x+5,Math.max(14,y-5));
  }
}
async function monitorLoop(run) {
  const capture = document.createElement('canvas'), video = $('camera');
  while (!run.closed) {
    if (!video.videoWidth || !video.videoHeight) { await wait(200); continue; }
    const pair=reusablePair(run);
    capture.width=pair?pair.width:640; capture.height=pair?pair.height:Math.max(1,Math.round(video.videoHeight*640/video.videoWidth));
    if(!pair)capture.getContext('2d').drawImage(video,0,0,capture.width,capture.height);
    const blob = pair?pair.blob:await jpeg(capture); if (run.closed) break;
    const seq=++run.sequence, before=performance.now();
    run.pending=upload('/api/fatigue/monitor/sessions/'+run.session+'/frame?sequence='+seq,blob,'frame.jpg',65000);
    let result;
    try{result=await run.pending;}catch(error){if(!run.closed)run.analytics?.fail(performance.now());throw error;}
    if (run.closed) break;
    const receivedAt=performance.now();
    run.analytics?.observe(result,receivedAt);
    let evidence=null;
    if(run.lab&&$('featureEnabled').checked){
      const lab=run.lab;
      evidence=F.compare(pair&&pair.epoch===lab.epoch?pair:null,result,receivedAt,lab.tracker.version);
      showPair(evidence);lab.pair=evidence.state==='unknown'?null:{time:pair.time,version:pair.version,epoch:pair.epoch};
    }
    const stale=!!result.observation_stale;
    lastObservationAt=stale?0:performance.now()-Math.max(0,Number(result.observation_age_seconds)||0)*1000;
    alertPolicy.observe(result,receivedAt);
    if(run.fusion){
      run.fusion.sample=M.capture(result,evidence,pair,receivedAt);
      const view=fusionView(run,receivedAt);
      run.analytics?.fusion(view.category,view.orientation==='sustained',receivedAt);
    }
    updateWarning();
    cameraState(stale?'unknown':result.state,stale?'Observation is stale':'Experimental model observation',stale?0:(result.consecutive_drowsy||0));
    set('frameLabel','Frame '+seq); set('summaryLatency',Number.isFinite(result.inference_time_ms)?result.inference_time_ms.toFixed(0):'—');
    if (!stale) drawDetections(result,capture.width,capture.height);
    else $('overlay').getContext('2d').clearRect(0,0,$('overlay').width,$('overlay').height);
    if (result.event && !stale) {
      log('Fatigue demo event','Three successive drowsy observations detected.','warn');
      if ($('relay').checked && geoRun?.ready) sendSimulationAlert(result.event.event_id);
    }
    await wait(Math.max(800,1250-(performance.now()-before)));
  }
}
$('startCamera').addEventListener('click',startCamera);
$('stopCamera').addEventListener('click',() => { if(cameraRun){log('Camera stopped','Local camera capture ended.');cleanupCamera(cameraRun);} });
setInterval(() => {
  if (cameraRun && lastObservationAt && performance.now()-lastObservationAt>10000) {
    cameraState('unknown','Observation expired');lastObservationAt=0;
    alertPolicy.reset();updateWarning();
    $('overlay').getContext('2d').clearRect(0,0,$('overlay').width,$('overlay').height);
  }
},500);

// Explicit one-time audio opt-in via Start monitoring or Test sound.
// Visual state never depends on audio availability. Repeated chirps require
// fresh model evidence; stale/unknown/awake/stop clears pending sounds.
const alertPolicy = new DriveSenseAlert.AlertPolicy();
let audio=null,masterGain=null,warningBuffer=null,loadingWarning=null,soundMuted=false,warningActive=false,warningCycles=0,tones=new Set();
function canPlay(){return !!audio&&audio.state==='running'&&!!warningBuffer&&!soundMuted&&Number($('soundVolume').value)>0;}
function updateGain(){if(masterGain)masterGain.gain.setValueAtTime(soundMuted?0:Number($('soundVolume').value)/100,audio.currentTime);}
async function armSound(){
  try{
    if(!audio||audio.state==='closed'){
      audio=new AudioContext();
      masterGain=audio.createGain();masterGain.connect(audio.destination);updateGain();
    }
    await audio.resume();
    if(!warningBuffer){
      if(!loadingWarning)loadingWarning=fetch('/warning.wav').then(r=>{
        if(!r.ok)throw new Error('Warning audio unavailable');
        return r.arrayBuffer();
      }).then(bytes=>audio.decodeAudioData(bytes)).then(buffer=>{warningBuffer=buffer;}).finally(()=>{loadingWarning=null;});
      await loadingWarning;
    }
    updateSoundStatus();return audio.state==='running'&&!!warningBuffer;
  }catch{set('soundStatus','Sound unavailable. Visual warning remains active.');return false;}
}
function stopSound(){
  for(const osc of tones){try{osc.stop();}catch{}}
  tones.clear();
}
function playChime(){
  if(!canPlay())return false;
  stopSound();
  const source=audio.createBufferSource();source.buffer=warningBuffer;source.connect(masterGain);
  tones.add(source);source.onended=()=>{tones.delete(source);source.disconnect();};
  source.start(audio.currentTime+.02);
  return true;
}
function updateSoundStatus(repeatMs=3000){
  const state = soundMuted||Number($('soundVolume').value)===0?'Muted — visual warning stays enabled.':
    canPlay()?(warningActive?'Repeating warning every '+(repeatMs/1000)+' seconds.':'Sound armed; waiting for sustained drowsiness.'):
    audio?'Sound not available; use Test sound.':'Sound will arm when monitoring starts.';
  if($('soundStatus').textContent!==state)set('soundStatus',state);
}
function updateWarning(){
  const now=performance.now();
  const fusion=cameraRun?.fusion?fusionView(cameraRun,now):null;
  const result=alertPolicy.tick(now,canPlay(),fusion?.repeatMs??3000);
  if(fusion)showEvidenceFusion(fusion);
  cameraRun?.analytics?.warning(result.active,performance.now());
  if(result.active!==warningActive){
    warningActive=result.active;$('warningDeck').dataset.warning=warningActive?'active':'inactive';
    set('warningKicker',warningActive?'SUSTAINED DROWSINESS OBSERVED':'DRIVER MONITORING');
    if(warningActive)log('Automatic fatigue warning','Three or more fresh drowsy observations. Tone repeats while evidence remains fresh.','warn');
    else{stopSound();log('Automatic warning cleared','Drowsy evidence ended, expired, or monitoring stopped.');}
  }
  if(result.beep&&playChime()){warningCycles++;cameraRun?.analytics?.cycle(performance.now(),fusion?.adaptive===true);set('warningCount',warningCycles);}
  updateSoundStatus(fusion?.repeatMs??3000);
}
$('testSound').addEventListener('click',async()=>{
  if(soundMuted||Number($('soundVolume').value)===0){set('soundStatus','Unmute and set a nonzero volume to test sound.');return;}
  if(await armSound()&&playChime()){log('Sound test','A local warning chime was requested.');set('soundStatus','Test tone played. Confirm you can hear it.');}
});
$('muteSound').addEventListener('click',async()=>{
  soundMuted=!soundMuted;$('muteSound').setAttribute('aria-pressed',String(soundMuted));set('muteSound',soundMuted?'Unmute':'Mute');
  if(soundMuted)stopSound();else await armSound();
  updateGain();updateWarning();
});
$('soundVolume').addEventListener('input',()=>{updateGain();if(Number($('soundVolume').value)===0)stopSound();updateWarning();});
setInterval(updateWarning,200);

// Voice commands use the existing text and WAV endpoints. Simulated state only.
const digitalTwin = window.DriveSenseTwin.mount(document,window);
// No actual command execution. AudioWorklet delivers mono PCM; stop the microphone before POST.
let voiceBusy=false, micRun=null, wakeRun=null, voiceCatalog=null, catalogBusy=false;
const VOICE_LANGUAGES={en:'English',kn:'Kannada',hi:'Hindi'};
function currentVoiceLanguage(){return 'en';}
function resetVoiceResult(){
  set('voiceAccepted','—');set('voiceScore','—');set('voiceLatency','— ms');
  set('voiceTranscript','Waiting for result…');set('voiceLanguageResult','—');
  set('voiceResponse','');$('voiceCanonical').hidden=true;
}
function renderVoiceExamples(){
  const catalog=$('voiceCatalog');catalog.replaceChildren();
  for(const row of voiceCatalog||[]){
    const example=row.examples?.en;
    if(typeof example!=='string'||!example.trim()||example.length>500)continue;
    const entry=document.createElement('span');entry.textContent=example;entry.lang='en';catalog.append(entry);
  }
  if(!catalog.children.length)set('voiceCatalog','Type or record a supported English command.');
}
async function loadVoiceCatalog(){
  if(catalogBusy)return;catalogBusy=true;
  try{
    const result=await request('/api/voice/commands',{timeout:7000});
    if(!Array.isArray(result.commands))throw new Error('Invalid command catalog');
    voiceCatalog=result.commands.filter(row=>row&&typeof row.intent==='string'&&row.examples&&typeof row.examples==='object');
    renderVoiceExamples();
  }catch{if(!voiceCatalog)set('voiceCatalog','Examples unavailable. Refresh services to retry.');}
  finally{catalogBusy=false;}
}
$('refresh').addEventListener('click',loadVoiceCatalog);loadVoiceCatalog();
function voiceControls(busy, recording=false) {
  voiceBusy=busy;
  // One microphone mode at a time; disable manual requests while wake mode is enabled.
  const locked=busy||!!wakeRun;
  $('sendCommand').disabled=locked; $('commandInput').disabled=locked;
  $('recordVoice').disabled=locked&&!recording;
  set('recordVoice',recording?'■ Cancel':'● Record');
  $('voiceStage').classList.toggle('recording',recording);
  for(const id of ['wakeToggle','wakeTogglePanel'])$(id).disabled=busy&&!wakeRun;
}
function renderVoice(result) {
  if(typeof window!=='undefined')window.DriveSenseAnalyticsPanel?.voice(result.accepted);
  set('voiceTranscript',result.text || 'No audible command');
  $('voiceTranscript').lang=['en','kn','hi'].includes(result.transcript_language||result.command_language)?(result.transcript_language||result.command_language):'';
  $('voiceResponse').lang=['en','kn','hi'].includes(result.response_language)?result.response_language:'en';
  const language=result.transcript_language||result.command_language||null;
  const label=Object.hasOwn(VOICE_LANGUAGES,language)?VOICE_LANGUAGES[language]:language?'Unsupported language':'Unknown';
  let details=language?label:'No language identified';
  if(result.language_source==='selected')details+=' · Selected';
  else if(result.language_source==='detected')details+=Number.isFinite(result.language_probability)?' · Detected '+Math.round(result.language_probability*100)+'%':' · Detected';
  else if(result.command_language)details+=' · Text command';
  if(result.command_language&&result.command_language!==language&&Object.hasOwn(VOICE_LANGUAGES,result.command_language))details+=' · '+VOICE_LANGUAGES[result.command_language]+' command';
  set('voiceLanguageResult',details);
  $('voiceCanonical').hidden=!(result.accepted===true&&typeof result.canonical_command==='string');
  if(!$('voiceCanonical').hidden)set('voiceCanonical','Action: '+result.canonical_command);
  set('voiceResponse',result.response || 'No response');
  set('voiceAccepted',result.accepted?'Recognized':'Not recognized');
  set('voiceScore',result.recognition_method==='exact_command'?'Exact':Number.isFinite(result.score)?Math.round(result.score*100)+'%':'—');
  set('voiceLatency',Number.isFinite(result.processing_ms)?Math.round(result.processing_ms)+' ms':'— ms');
  set('voiceStatus',result.accepted?'Command recognized':'Command rejected');
  const simulation=digitalTwin?.applyVoice(result);
  set('voiceHint',simulation?.handled?'Simulation · '+simulation.description:result.reason==='uncertain_language'?'Repeat the command clearly in English. No action applied.':result.reason==='unsupported_language'?'Use an English command. No action applied.':'No simulated action applied. Try a listed command.');
  if(simulation?.changed)log('Digital twin updated',simulation.description);
  log(result.accepted?'Voice command recognized':'Voice command rejected',result.accepted?String(result.intent).replaceAll('_',' '):'No supported intent accepted',result.accepted?'':'warn');
}
function voiceError(error) {
  resetVoiceResult();set('voiceTranscript','Command unavailable');set('voiceStatus','Command unavailable'); set('voiceHint',errorMessage(error)); log('Voice request failed',errorMessage(error),'error');
}
async function submitText(text) {
  if(voiceBusy||wakeRun||!text.trim())return;
  const language=currentVoiceLanguage();resetVoiceResult();voiceControls(true);set('voiceStatus','Analyzing command…');set('voiceHint','Waiting for the local intent classifier.');
  try { renderVoice(await jsonPost('/api/voice/predict',{text:text.trim(),language},65000)); }
  catch(error){voiceError(error);}finally{voiceControls(false);}
}
$('commandForm').addEventListener('submit',e=>{e.preventDefault();submitText($('commandInput').value);});
function wavBlob(samples, rate) {
  const b=new ArrayBuffer(44+samples.length*2),v=new DataView(b);
  const write=(offset,str)=>{for(let i=0;i<str.length;i++)v.setUint8(offset+i,str.charCodeAt(i));};
  write(0,'RIFF');v.setUint32(4,b.byteLength-8,true);write(8,'WAVE');write(12,'fmt ');v.setUint32(16,16,true);
  v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,rate,true);v.setUint32(28,rate*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);
  write(36,'data');v.setUint32(40,samples.length*2,true);
  for(let i=0;i<samples.length;i++){const s=Math.max(-1,Math.min(1,samples[i]||0));v.setInt16(44+i*2,s<0?s*32768:s*32767,true);}
  return new Blob([b],{type:'audio/wav'});
}
async function releaseMic(run) {
  if(run.released)return;
  run.released=true;clearTimeout(run.timer);stopTracks(run.stream);
  if(run.node){run.node.port.onmessage=null;try{run.node.disconnect();}catch{}}
  try{run.source?.disconnect();}catch{}
  if(run.context&&run.context.state!=='closed')await run.context.close().catch(()=>{});
}
async function recordVoice() {
  if(micRun){const run=micRun;run.cancelled=true;run.finish?.(null);await releaseMic(run);if(micRun===run)micRun=null;voiceControls(false);set('voiceStatus','Recording cancelled');set('voiceHint','No audio was submitted.');return;}
  if(voiceBusy||wakeRun)return;
  if(!navigator.mediaDevices?.getUserMedia||!window.AudioContext)return voiceError(new Error('Microphone or Web Audio is unavailable.'));
  const run={cancelled:false,stream:null,context:null,node:null,source:null,language:currentVoiceLanguage()};micRun=run;
  voiceControls(true,true);set('voiceStatus','Requesting microphone…');set('voiceHint','Starting consents to five seconds of local audio processing.');
  try {
    const stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1},video:false});
    if(run.cancelled){stopTracks(stream);return;}
    run.stream=stream;
    try{run.context=new AudioContext({sampleRate:16000});}catch{run.context=new AudioContext();}
    if(run.context.sampleRate<8000||run.context.sampleRate>48000)throw new Error('Unsupported microphone sample rate. Try text commands.');
    await run.context.audioWorklet.addModule('/pcm-worklet.js');if(run.cancelled)return;
    await run.context.resume();if(run.cancelled)return;
    const rate=run.context.sampleRate,target=Math.round(rate*5),samples=new Float32Array(target);let size=0;
    run.source=run.context.createMediaStreamSource(run.stream);run.node=new AudioWorkletNode(run.context,'pcm-capture',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1]});
    set('voiceStatus','Listening for 5 seconds…');set('voiceHint','Speak one supported command.');
    const recorded=await new Promise((resolve,reject)=>{
      run.finish=resolve;run.timer=setTimeout(()=>reject(new Error('Microphone capture timed out')),8500);
      run.node.port.onmessage=e=>{
        if(run.cancelled)return;
        const data=e.data,n=Math.min(target-size,data.length);samples.set(data.subarray(0,n),size);size+=n;
        if(size>=target){run.node.port.onmessage=null;resolve(samples);}
      };
      run.source.connect(run.node);run.node.connect(run.context.destination);
    });
    await releaseMic(run);if(run.cancelled||!recorded)return;
    micRun=null;resetVoiceResult();voiceControls(true);set('voiceStatus','Transcribing locally…');set('voiceHint','First audio request may take longer while the model loads.');
    renderVoice(await upload('/api/voice/audio',wavBlob(recorded,rate),'command.wav',245000,{language:run.language}));
  }catch(error){if(!run.cancelled)voiceError(error);}
  finally{await releaseMic(run);if(micRun===run)micRun=null;if(!run.cancelled)voiceControls(false);}
}
$('recordVoice').addEventListener('click',recordVoice);

// Explicit consent once per app session. The wake phrase is recognized locally
// from bounded speech-like segments, not by a cloud microphone service.
function wakeUI(state,status,detail){
  $('wakeModule').dataset.state=state;$('wakeTopState').dataset.state=state;
  set('wakeStatus',status);set('wakeHint',detail);
  set('wakeTopLabel',state==='off'||state==='error'?'Microphone off':state==='starting'?'Requesting mic':state==='awake'?'Assistant awake':'Hands-free on');
  for(const id of ['wakeToggle','wakeTogglePanel']){
    const button=$(id);button.setAttribute('aria-pressed',String(!!wakeRun));
    button.textContent=wakeRun?'Disable hands-free':'Enable hands-free';
  }
}
function sleepWake(run){
  if(wakeRun!==run)return;
  wakeUI('standby','Waiting for wake phrase','Say “Hey DriveSense” followed by a command, or wait for the awake indicator.');
}
async function stopWake(message='Hands-free is off',state='off'){
  const run=wakeRun;
  wakeRun=null;
  if(run){run.cancelled=true;run.gate.reset();run.abort?.abort();clearInterval(run.expiry);await releaseMic(run).catch(()=>{});}
  if(!wakeRun){wakeUI(state,message,state==='error'?'Check microphone permission and the local voice service. Enable again to retry.':'Microphone released. Enable hands-free again or use an English text command.');voiceControls(false);}
}
async function processWake(run,samples,rate){
  if(wakeRun!==run||run.busy)return;
  run.busy=true;run.abort=new AbortController();
  const signal=run.abort.signal,captured=performance.now();
  wakeUI('processing','Listening locally…','Recognizing the speech segment on your computer.');
  try{
    const heard=await upload('/api/voice/transcribe',wavBlob(samples,rate),'wake.wav',245000,{},signal);
    if(wakeRun!==run||run.cancelled)return;
    const decision=run.gate.consume(heard.text,captured);
    if(decision.type==='awake'){
      // Start the follow-up window when the wake acknowledgement is visible,
      // not when the potentially slow CPU transcription began.
      run.gate.until=performance.now()+run.gate.windowMs;
      wakeUI('awake','I’m listening','Say one English vehicle command within 10 seconds.');
    }else if(decision.type==='command'){
      wakeUI('processing','Understanding command…','Only the virtual vehicle can change.');
      resetVoiceResult();
      const result=await request('/api/voice/predict',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text:decision.text,language:'en'}),timeout:65000,signal});
      if(wakeRun!==run||run.cancelled)return;
      renderVoice(result);sleepWake(run);
    }else if(run.gate.awake(performance.now())){
      wakeUI('awake','I’m listening','Say one English vehicle command within 10 seconds.');
    }else sleepWake(run);
  }catch(error){if(wakeRun===run&&!run.cancelled)await stopWake('Hands-free unavailable: '+errorMessage(error),'error');}
  finally{run.busy=false;run.buffer?.reset();}
}
async function startWake(){
  if(wakeRun||voiceBusy||micRun)return;
  if(!navigator.mediaDevices?.getUserMedia||!window.AudioContext){wakeUI('error','Microphone unavailable','Use an English text command.');return;}
  const run={cancelled:false,busy:false,gate:new window.DriveSenseWake.PhraseGate()};wakeRun=run;
  voiceControls(false);wakeUI('starting','Requesting microphone…','Enable only if you consent to ongoing local speech processing. No audio is saved.');
  try{
    const stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true},video:false});
    if(wakeRun!==run){stopTracks(stream);return;}
    run.stream=stream;
    try{run.context=new AudioContext({sampleRate:16000});}catch{run.context=new AudioContext();}
    const rate=run.context.sampleRate;
    if(rate<8000||rate>48000)throw new Error('Unsupported sample rate');
    await run.context.audioWorklet.addModule('/pcm-worklet.js');
    if(wakeRun!==run)return;
    await run.context.resume();if(wakeRun!==run)return;
    run.buffer=new window.DriveSenseWake.UtteranceBuffer(rate);
    run.source=run.context.createMediaStreamSource(stream);
    run.node=new AudioWorkletNode(run.context,'pcm-capture',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1]});
    run.node.port.onmessage=e=>{
      if(wakeRun!==run||run.busy)return; // never queue utterances during inference
      const samples=run.buffer.push(e.data);if(samples)void processWake(run,samples,rate);
    };
    for(const track of stream.getTracks())track.addEventListener?.('ended',()=>{if(wakeRun===run)void stopWake('Microphone disconnected','error');});
    run.source.connect(run.node);run.node.connect(run.context.destination);
    run.expiry=setInterval(()=>{if(wakeRun===run&&!run.busy&&run.gate.until&&!run.gate.awake(performance.now())){run.gate.reset();sleepWake(run);}},300);
    sleepWake(run);
  }catch(error){if(wakeRun===run)await stopWake('Hands-free unavailable: '+errorMessage(error),'error');}
  finally{if(wakeRun!==run)await releaseMic(run).catch(()=>{});}
}
for(const id of ['wakeToggle','wakeTogglePanel'])$(id).addEventListener('click',()=>wakeRun?stopWake():startWake());

// Four test sockets with deterministic coordinates. Registration and periodic
// renewal are explicit; the server controls matching, expiry and deduplication.
let geoRun=null, receipts=0, sending=false;
const fixtures=[{name:'A',meters:0,bearing:0},{name:'B',meters:100,bearing:90},{name:'C',meters:450,bearing:315},{name:'D',meters:800,bearing:45}];
const radar = new DriveSenseRadar($('radarCanvas'));radar.setDrivers(fixtures);
$('viewRadar').addEventListener('click',()=>{
  const top=radar.toggleTop();$('viewRadar').setAttribute('aria-pressed',String(top));set('viewRadar',top?'3D view':'Top view');
  if(top)$('orbitRadar').setAttribute('aria-pressed','false');
});
$('orbitRadar').addEventListener('click',()=>{
  const orbit=radar.toggleOrbit();$('orbitRadar').setAttribute('aria-pressed',String(orbit));
  if(orbit){$('viewRadar').setAttribute('aria-pressed','false');set('viewRadar','Top view');}
});
if(radar.reduce){$('orbitRadar').disabled=true;$('orbitRadar').title='Reduced motion is enabled';}

const geoCoords=({meters,bearing})=>{
  const a=meters/6371000,b=bearing*Math.PI/180;
  return {latitude:Math.asin(Math.sin(a)*Math.cos(b))*180/Math.PI,
    longitude:Math.atan2(Math.sin(b)*Math.sin(a),Math.cos(a))*180/Math.PI};
};
function ack(socket,event,data){return new Promise((resolve,reject)=>socket.timeout(4500).emit(event,data,(error,result)=>{
  if(error)reject(error);else if(!result?.ok)reject(new Error(result?.error||'Simulation request rejected'));else resolve(result);
}));}
function connectSocket(socket){return new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>reject(new Error('Simulation connection timed out')),5000);
  socket.once('connect',()=>{clearTimeout(timer);resolve();});
  socket.once('connect_error',error=>{clearTimeout(timer);reject(error);});socket.connect();
});}
function geoUI(connected, pending=false) {
  radar.setConnected(connected);
  $('startGeo').disabled=connected||pending;$('stopGeo').disabled=!connected&&!pending;
  $('sendAlert').disabled=!connected||sending;
  $('relay').disabled=!connected;if(!connected)$('relay').checked=false;
  set('radarCaption',connected?'4 synthetic sessions · 500 m radius':pending?'Connecting simulation…':'Simulation disconnected');
  if(!connected)for(const f of fixtures.slice(1))set('driver'+f.name,'Not connected');
}
function stopGeo(run=geoRun, message='Simulation disconnected.') {
  if(!run||run.closed)return;
  run.closed=true;run.ready=false;clearInterval(run.timer);
  run.drivers.forEach(d=>d.socket.disconnect());
  if(geoRun===run){geoRun=null;sending=false;geoUI(false);set('geoHint',message);}
}
async function renewGeo(run) {
  if(run.closed||run.renewing)return;
  run.renewing=true;
  try { await Promise.all(run.drivers.map(d=>ack(d.socket,'update_location',geoCoords(d)))); }
  catch(error){if(!run.closed){log('Simulation stopped',errorMessage(error),'error');stopGeo(run,errorMessage(error));}}
  finally{run.renewing=false;}
}
async function startGeo() {
  if(geoRun)return;
  if(typeof io!=='function')return set('geoHint','Socket.IO client unavailable. Refresh the dashboard.');
  const run={closed:false,ready:false,drivers:[],timer:null,renewing:false};geoRun=run;geoUI(false,true);
  set('geoHint','Registering synthetic location sessions…');
  try {
    for(const f of fixtures){
      if(run.closed)return;
      const socket=io({forceNew:true,autoConnect:false,reconnection:false});
      const d={...f,socket};run.drivers.push(d);
      socket.on('disconnect',()=>{if(!run.closed){log('Simulation disconnected','A synthetic socket disconnected.','warn');stopGeo(run,'A simulation connection was lost.');}});
      if(d.name!=='A')socket.on('nearby_alert',event=>{
        if(run.closed||!event.simulated)return;
        receipts++;window.DriveSenseAnalyticsPanel.receipt();set('receiptCount',receipts);set('driver'+d.name,'Alert received');
        radar.receive(d.name);
        log('Driver '+d.name+' received event',event.distanceMeters+' m · Synthetic proximity notification','warn');
      });
      await connectSocket(socket);if(run.closed)return;
      await ack(socket,'register',{simulation:true,consent:true});if(run.closed)return;
      await ack(socket,'update_location',geoCoords(d));
    }
    if(run.closed)return;
    run.ready=true;geoUI(true);set('driverB','In range');set('driverC','In range');set('driverD','Outside radius');
    set('geoHint','Synthetic sessions connected. Send an optional test event; cooldown 20 seconds.');
    run.timer=setInterval(()=>renewGeo(run),10000);
    log('Proximity simulation connected','Four synthetic clients at 0, 100, 450 and 800 metres.');
  }catch(error){if(!run.closed){log('Simulation unavailable',errorMessage(error),'error');stopGeo(run,errorMessage(error));}}
}
async function sendSimulationAlert(eventId=crypto.randomUUID()) {
  const run=geoRun;if(!run?.ready||sending)return;
  sending=true;geoUI(true);
  try {
    const result=await ack(run.drivers[0].socket,'drowsy_alert',{eventId,type:'fatigue_demo'});
    if(run.closed)return;
    set('geoHint','Server matched '+result.matchedSessions+' nearby sessions. Received events appear in the activity log.');
    log('Synthetic event submitted',result.matchedSessions+' matched sessions. Count is not proof of delivery.','warn');
  }catch(error){if(!run.closed){set('geoHint',errorMessage(error));log('Simulation event rejected',errorMessage(error),'warn');}}
  finally{if(geoRun===run){sending=false;geoUI(run.ready);}}
}
$('startGeo').addEventListener('click',startGeo);
$('stopGeo').addEventListener('click',()=>{log('Simulation disconnected','Synthetic sockets closed.');stopGeo();});
$('sendAlert').addEventListener('click',()=>sendSimulationAlert());
window.addEventListener('pagehide',()=>{
  stopTracks(cameraRun?.stream);if(cameraRun)cameraRun.closed=true;
  alertPolicy.reset();stopSound();audio?.close().catch(()=>{});
  if(micRun){micRun.cancelled=true;stopTracks(micRun.stream);}
  void stopWake();
  stopGeo();
});
