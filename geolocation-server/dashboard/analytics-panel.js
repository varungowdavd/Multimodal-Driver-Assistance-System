'use strict';
(function(){
  const A=DriveSenseAnalytics;
  const $=id=>document.getElementById(id);
  const storageKey='drivesense.analytics.v1';
  const localFallback={
    async load(){return JSON.parse(localStorage.getItem(storageKey)||'[]');},
    async save(value){localStorage.setItem(storageKey,JSON.stringify(value));}
  };
  const storage=window.driveSenseHistory||localFallback;
  const status=message=>{$('analyticsNotice').textContent=message;};
  let current=null,history=[],selection='current',busy=true,ready=false,inspected=null;
  const duration=ms=>{const s=Math.floor(ms/1000);return Math.floor(s/60)+'m '+String(s%60).padStart(2,'0')+'s';};
  const fmt=v=>v===null?'—':Math.round(v).toLocaleString();
  function selected(){return selection==='current'?current?.snapshot(performance.now()):history.find(s=>s.id===selection);}
  function options(){
    const select=$('analyticsSession');
    select.replaceChildren(new Option(current?.active?'Live session':'Latest session','current'));
    for(const s of history)select.append(new Option(new Date(s.startedAt).toLocaleString()+' · '+duration(s.elapsedMs),s.id));
    if(selection!=='current'&&!history.some(s=>s.id===selection))selection='current';
    select.value=selection;
  }
  function chart(s){
    const canvas=$('analyticsChart'),rect=canvas.getBoundingClientRect(),dpr=Math.min(window.devicePixelRatio||1,2);
    if(rect.width<10||rect.height<10)return;
    canvas.width=Math.round(rect.width*dpr);canvas.height=Math.round(rect.height*dpr);
    const ctx=canvas.getContext('2d');ctx.scale(dpr,dpr);
    const w=rect.width,h=rect.height,left=42,right=14,top=18,bottom=35,plotW=w-left-right,plotH=h-top-bottom;
    const mode=$('analyticsMetric').value;
    const groups=mode==='observations'?[['awake','#27a888'],['drowsy','#ee8747'],['unknown','#92a1b6'],['failed','#c45170']]:
      mode==='warnings'?[['fatigueEvents','#e4ad54'],['warningEpisodes','#e77b4a'],['warningCycles','#b92d5b']]:
      mode==='orientation'?[['orientationNeutral','#27a888'],['orientationDeviation','#8c73ca'],['orientationUnknown','#92a1b6']]:
      mode==='fusion'?[['fusionUnknown','#a1adbd'],['fusionBaseline','#6087b7'],['fusionMixed','#c3a65b'],['fusionOpen','#53a78e'],['fusionClosure','#d57c47']]:[];
    const legends=mode==='observations'?[['Awake','#27a888'],['Drowsy','#ee8747'],['Unknown','#92a1b6'],['Failed requests','#c45170']]:
      mode==='warnings'?[['Fatigue events','#e4ad54'],['Warning episodes','#e77b4a'],['Chimes scheduled','#b92d5b']]:
      mode==='orientation'?[['Within reference','#27a888'],['Deviation','#8c73ca'],['Unknown','#92a1b6']]:
      mode==='fusion'?[['Unknown','#a1adbd'],['YOLO only','#6087b7'],['Mixed','#c3a65b'],['Open agreement','#53a78e'],['Closure agreement','#d57c47']]:[['Mean inference (ms)','#4375c4']];
    $('analyticsLegend').replaceChildren(...legends.map(([label,color])=>{const item=document.createElement('span'),dot=document.createElement('i');dot.style.background=color;item.append(dot,document.createTextNode(label));return item;}));
    ctx.font='11px "Segoe UI", sans-serif';ctx.fillStyle='#66758b';ctx.textAlign='center';
    if(s&&mode==='fusion'&&!s.fusionAvailable){ctx.fillText('Fusion not recorded in this older session',w/2,h/2);return;}
    if(s&&mode==='fusion'&&groups.every(([k])=>s.totals[k]===0)){ctx.fillText('No fused observations recorded',w/2,h/2);return;}
    if(s&&mode==='orientation'&&!s.orientationAvailable){ctx.fillText('Orientation not recorded in this older session',w/2,h/2);return;}
    if(s&&mode==='orientation'&&s.totals.orientationNeutral+s.totals.orientationDeviation+s.totals.orientationUnknown===0){ctx.fillText('No calibrated orientation observations',w/2,h/2);return;}
    if(!s||(mode!=='orientation'&&A.samples(s.totals)+s.totals.failed+s.totals.warningEpisodes===0)){
      ctx.fillText('No observations recorded yet',w/2,h/2);return;
    }
    const bins=s.bins;const vals=bins.map(b=>mode==='latency'?A.mean(b):groups.reduce((n,[k])=>n+b[k],0));
    if(mode==='latency'&&vals.every(v=>v===null)){ctx.fillText('No measured inference latency',w/2,h/2);return;}
    const quantum=mode==='latency'?25:1;
    const max=Math.max(quantum*4,Math.ceil(Math.max(...vals.filter(v=>v!==null))/(quantum*4))*quantum*4);
    for(let i=0;i<=4;i++){
      const y=top+plotH-i*plotH/4;ctx.strokeStyle='#e2e8ef';ctx.beginPath();ctx.moveTo(left,y);ctx.lineTo(w-right,y);ctx.stroke();
      ctx.fillStyle='#66758b';ctx.textAlign='right';ctx.fillText(String(Math.round(max*i/4)),left-7,y+4);
    }
    const stride=plotW/bins.length;
    if(mode==='latency'){
      ctx.strokeStyle='#4375c4';ctx.lineWidth=2.5;let prev=null;
      vals.forEach((v,i)=>{if(v===null){prev=null;return;}const x=left+(i+.5)*stride,y=top+plotH-v/max*plotH;
        if(prev){ctx.beginPath();ctx.moveTo(...prev);ctx.lineTo(x,y);ctx.stroke();}
        ctx.fillStyle='#4375c4';ctx.beginPath();ctx.arc(x,y,3,0,Math.PI*2);ctx.fill();prev=[x,y];});
    }else bins.forEach((bin,i)=>{
      let y=top+plotH;const bw=Math.min(28,stride*.76),x=left+(i+.5)*stride-bw/2;
      for(const [key,color] of groups){const bh=bin[key]/max*plotH;if(bh>0){ctx.fillStyle=color;ctx.fillRect(x,y-bh,bw,bh);y-=bh;}}
    });
    if(inspected!==null&&inspected<bins.length){
      const x=left+(inspected+.5)*stride;ctx.strokeStyle='#345769';ctx.setLineDash([4,4]);ctx.beginPath();ctx.moveTo(x,top);ctx.lineTo(x,top+plotH);ctx.stroke();ctx.setLineDash([]);
    }
    ctx.fillStyle='#66758b';ctx.textAlign='center';
    const marks=Math.min(4,bins.length-1);
    for(let i=0;i<=marks;i++){const j=marks?Math.round(i*(bins.length-1)/marks):0;ctx.fillText(duration(j*s.binMs),left+(j+.5)*stride,h-12);}
  }
  function render(){
    const s=selected(),t=s?.totals,has=!!s;
    const live=s?.reason==='live';
    $('analyticsState').textContent=live?'Live':has?'Completed':'Standby';
    $('analyticsState').dataset.state=live?'online':'pending';
    $('analyticsDuration').textContent=has?duration(s.elapsedMs):'—';
    $('analyticsSamples').textContent=has?A.samples(t).toLocaleString():'—';
    $('analyticsDrowsy').textContent=has&&A.samples(t)?(100*t.drowsy/A.samples(t)).toFixed(1)+'%':'—';
    $('analyticsWarnings').textContent=has?t.warningEpisodes:'—';
    $('analyticsLatency').textContent=has?fmt(A.mean(t)):'—';
    $('analyticsBreakdown').textContent=has?[t.awake+' awake',t.drowsy+' drowsy',t.unknown+' unknown',t.failed+' failed'].join(' · '):'Start a stationary monitoring session.';
    $('analyticsEvents').textContent=has?t.fatigueEvents+' fatigue events · '+t.warningCycles+' automatic chimes scheduled':'—';
    $('analyticsOther').textContent=has?t.voiceAccepted+' accepted / '+t.voiceRejected+' rejected voice results · '+t.syntheticReceipts+' synthetic receipts':'—';
    $('analyticsOrientation').textContent=has?s.orientationAvailable?
      t.orientationNeutral+' within reference · '+t.orientationDeviation+' deviation · '+t.orientationUnknown+' unknown · '+t.orientationEpisodes+' sustained episodes':
      'Not recorded in Phase 11 sessions.':'—';
    $('analyticsFusion').textContent=has?s.fusionAvailable?
      t.fusionOpen+' open agreement · '+t.fusionClosure+' closure agreement · '+t.fusionMixed+' mixed · '+t.fusionBaseline+' YOLO only · '+t.fusionUnknown+' unknown':
      'Not recorded in older sessions.':'—';
    $('analyticsAdaptive').textContent=has&&s.fusionAvailable?t.fusionOrientationContext+' paired sustained pose contexts · '+t.adaptiveChimes+' adaptive chimes scheduled':'—';
    const bin=has&&inspected!==null?s.bins[inspected]:null;
    $('analyticsInspect').textContent=bin&&$('analyticsMetric').value==='fusion'?
      (s.fusionAvailable?duration(inspected*s.binMs)+' · '+bin.fusionOpen+' open / '+bin.fusionClosure+' closure / '+bin.fusionMixed+' mixed / '+bin.fusionBaseline+' YOLO only / '+bin.fusionUnknown+' unknown · '+bin.adaptiveChimes+' adaptive chimes':'Fusion not recorded'):
      bin&&$('analyticsMetric').value==='orientation'?
      (s.orientationAvailable?duration(inspected*s.binMs)+' · '+bin.orientationNeutral+' within reference / '+bin.orientationDeviation+' deviation / '+bin.orientationUnknown+' unknown · '+bin.orientationEpisodes+' sustained episodes':'Orientation not recorded'):
      bin?duration(inspected*s.binMs)+' · '+bin.awake+' awake / '+bin.drowsy+' drowsy / '+bin.unknown+' unknown / '+bin.failed+' failed · '+bin.warningEpisodes+' warning episodes · mean '+fmt(A.mean(bin))+' ms':'Select a bar or point to inspect its interval.';
    $('analyticsBin').textContent=has?'Interval: '+duration(s.binMs)+' · sample counts, not time at risk':'No data';
    $('analyticsSave').disabled=busy||!ready||!has||live||history.some(x=>x.id===s.id);
    $('analyticsDelete').disabled=busy||!ready||!has||!history.some(x=>x.id===s.id);
    $('analyticsClear').disabled=busy||!ready||!history.length;
    $('analyticsSummary').disabled=!has||live;
    $('analyticsTimeline').disabled=!has||live;
    const tbody=$('analyticsRows');
    if($('analyticsTable').open){
      tbody.replaceChildren(...(s?.bins||[]).map((b,i)=>{
        const tr=document.createElement('tr');
        const cells=[duration(i*s.binMs),b.awake,b.drowsy,b.unknown,b.failed,b.fatigueEvents,b.warningEpisodes,b.warningCycles,fmt(A.mean(b)),...['orientationNeutral','orientationDeviation','orientationUnknown','orientationEpisodes'].map(k=>s.orientationAvailable?b[k]:'—'),...['fusionUnknown','fusionBaseline','fusionMixed','fusionOpen','fusionClosure','fusionOrientationContext','adaptiveChimes'].map(k=>s.fusionAvailable?b[k]:'—')];
        for(const value of cells){const td=document.createElement('td');td.textContent=value;tr.append(td);}return tr;
      }));
    }
    chart(s);
  }
  async function persist(next,message){
    if(busy||!ready)return;
    busy=true;render();
    try{await storage.save(next);history=next;options();status(message);}
    catch{status('Unable to write history. Your unsaved session is still available for export.');}
    finally{busy=false;render();}
  }
  $('analyticsSession').addEventListener('change',e=>{selection=e.target.value;inspected=null;render();});
  $('analyticsMetric').addEventListener('change',()=>{inspected=null;render();});
  $('analyticsChart').addEventListener('click',e=>{
    const s=selected(),r=$('analyticsChart').getBoundingClientRect();
    if(!s||r.width<=56)return;
    const fraction=(e.clientX-r.left-42)/(r.width-56);
    if(fraction<0||fraction>1)return;
    inspected=Math.min(s.bins.length-1,Math.floor(fraction*s.bins.length));render();
  });
  $('analyticsTable').addEventListener('toggle',render);
  $('analyticsSave').addEventListener('click',()=>{
    const s=selected();if(!s||s.reason==='live'||busy||!ready)return;
    persist(A.addSaved(history,s),'Session saved on this device. Up to 20 summaries are retained.');
  });
  $('analyticsDelete').addEventListener('click',()=>{
    const s=selected();if(s&&window.confirm('Delete this saved summary?'))persist(history.filter(x=>x.id!==s.id),'Saved summary removed.');
  });
  $('analyticsClear').addEventListener('click',()=>{
    if(window.confirm('Delete all saved DriveSense analytics summaries?'))persist([],'Saved history cleared.');
  });
  function download(text,name){
    const url=URL.createObjectURL(new Blob([text],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');
    a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  $('analyticsSummary').addEventListener('click',()=>{const s=selected();if(s&&s.reason!=='live')download(A.summaryCSV(s),'drivesense-'+s.id+'-summary.csv');});
  $('analyticsTimeline').addEventListener('click',()=>{const s=selected();if(s&&s.reason!=='live')download(A.timelineCSV(s),'drivesense-'+s.id+'-timeline.csv');});
  if(typeof ResizeObserver==='function')new ResizeObserver(render).observe($('analyticsChart'));
  setInterval(()=>{if(current?.active)render();},1000);
  Promise.resolve().then(()=>storage.load()).then(value=>{history=A.normalizeHistory(value);if(!current&&history.length)selection=history[0].id;ready=true;status('History is local. No session is saved until you choose Save session.');}).catch(()=>status('Saved history unavailable. CSV export still works.')).finally(()=>{busy=false;options();render();});
  window.DriveSenseAnalyticsPanel={
    start(){current=new A.Session(crypto.randomUUID(),Date.now(),performance.now());selection='current';inspected=null;options();render();return current;},
    finish(run,reason){if(run){run.finish(performance.now(),reason);if(run===current){options();render();}}},
    voice(accepted){current?.voice(accepted,performance.now());},
    receipt(){current?.receipt(performance.now());}
  };
})();
