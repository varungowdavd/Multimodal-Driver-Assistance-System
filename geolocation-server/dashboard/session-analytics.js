'use strict';
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.DriveSenseAnalytics=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  const VERSION=1, MAX_SESSIONS=20, MAX_BINS=120, INITIAL_BIN_MS=30000;
  const COUNTS=['awake','drowsy','unknown','failed','fatigueEvents','warningEpisodes','warningCycles','voiceAccepted','voiceRejected','syntheticReceipts','latencyCount'];
  const VALUES=[...COUNTS,'latencySum','latencyMax'];
  const blank=()=>Object.fromEntries(VALUES.map(k=>[k,0]));
  const finite=(v)=>typeof v==='number'&&Number.isFinite(v)&&v>=0;
  function merge(target,source){
    for(const k of VALUES)target[k]=k==='latencyMax'?Math.max(target[k],source[k]):target[k]+source[k];
    return target;
  }
  function summarize(bins){return bins.reduce((total,bin)=>merge(total,bin),blank());}
  class Session{
    constructor(id,wallTime,monotonicTime){
      this.id=id;this.startedAt=wallTime;this.start=monotonicTime;this.elapsed=0;this.binMs=INITIAL_BIN_MS;this.bins=[];this.active=true;this.warningActive=false;
    }
    advance(now){
      this.elapsed=Math.max(this.elapsed,Math.floor(now-this.start),0);
      while(Math.floor(this.elapsed/this.binMs)>=MAX_BINS){
        const compact=[];
        this.bins.forEach((bin,i)=>{const j=Math.floor(i/2);compact[j]=merge(compact[j]||blank(),bin);});
        this.bins=compact;this.binMs*=2;
      }
      const index=Math.floor(this.elapsed/this.binMs);
      while(this.bins.length<=index)this.bins.push(blank());
      return this.bins[index];
    }
    observe(result,now){
      if(!this.active)return;
      const bin=this.advance(now);
      const state=result?.observation_stale===false&&['awake','drowsy'].includes(result.state)?result.state:'unknown';
      bin[state]++;
      if(state==='drowsy'&&result.event)bin.fatigueEvents++;
      const latency=result?.inference_time_ms;
      if(finite(latency)&&latency<=120000){bin.latencyCount++;bin.latencySum+=latency;bin.latencyMax=Math.max(bin.latencyMax,latency);}
    }
    fail(now){if(this.active)this.advance(now).failed++;}
    warning(active,now){
      if(!this.active)return;
      if(active===true&&!this.warningActive)this.advance(now).warningEpisodes++;
      this.warningActive=active===true;
    }
    cycle(now){if(this.active&&this.warningActive)this.advance(now).warningCycles++;}
    voice(accepted,now){if(this.active&&typeof accepted==='boolean')this.advance(now)[accepted?'voiceAccepted':'voiceRejected']++;}
    receipt(now){if(this.active)this.advance(now).syntheticReceipts++;}
    finish(now,reason='stopped'){
      if(this.active){this.advance(now);this.active=false;this.reason=reason;this.warningActive=false;}
      return this.snapshot(now);
    }
    snapshot(now){
      if(this.active)this.advance(now);
      const bins=this.bins.map(b=>({...b}));
      return {version:VERSION,id:this.id,startedAt:this.startedAt,elapsedMs:this.elapsed,binMs:this.binMs,reason:this.active?'live':this.reason,bins,totals:summarize(bins)};
    }
  }
  // All persisted properties are reconstructed from a narrow numeric schema.
  // Totals are derived rather than trusted. No arbitrary strings/media/coordinates.
  function normalize(session){
    if(!session||session.version!==VERSION||typeof session.id!=='string'||!/^[a-f0-9-]{36}$/i.test(session.id)||
      !Number.isSafeInteger(session.startedAt)||session.startedAt<0||session.startedAt>8640000000000000||
      !Number.isSafeInteger(session.elapsedMs)||session.elapsedMs<0||session.elapsedMs>31536000000||
      !['stopped','disconnected','error'].includes(session.reason)||
      !Number.isSafeInteger(session.binMs)||session.binMs<INITIAL_BIN_MS||!Number.isInteger(Math.log2(session.binMs/INITIAL_BIN_MS))||
      !Array.isArray(session.bins)||session.bins.length<1||session.bins.length>MAX_BINS||
      session.bins.length!==Math.floor(session.elapsedMs/session.binMs)+1)return null;
    const bins=[];
    for(const b of session.bins){
      if(!b||COUNTS.some(k=>!Number.isSafeInteger(b[k])||b[k]<0||b[k]>1000000000)||
        !finite(b.latencySum)||!finite(b.latencyMax)||b.latencyCount>b.awake+b.drowsy+b.unknown||
        b.fatigueEvents>b.drowsy||b.latencyMax>120000||b.latencySum>b.latencyCount*120000||
        b.latencySum<b.latencyMax||(b.latencyCount===0&&(b.latencySum!==0||b.latencyMax!==0)))return null;
      bins.push(Object.fromEntries(VALUES.map(k=>[k,b[k]])));
    }
    return {version:VERSION,id:session.id,startedAt:session.startedAt,elapsedMs:session.elapsedMs,binMs:session.binMs,reason:session.reason,bins,totals:summarize(bins)};
  }
  function normalizeHistory(value){
    if(!Array.isArray(value))return [];
    const distinct=new Map();
    for(const v of value.slice(0,MAX_SESSIONS)){const s=normalize(v);if(s&&!distinct.has(s.id))distinct.set(s.id,s);}
    return [...distinct.values()].sort((a,b)=>b.startedAt-a.startedAt);
  }
  function addSaved(history,session){
    const valid=normalize(session);if(!valid)throw new Error('Only a completed, valid session can be saved.');
    return normalizeHistory([valid,...history.filter(s=>s.id!==valid.id)].slice(0,MAX_SESSIONS));
  }
  const samples=t=>t.awake+t.drowsy+t.unknown;
  const mean=t=>t.latencyCount?t.latencySum/t.latencyCount:null;
  function csvCell(v){
    let s=String(v??'');if(/^\s*[=+@-]|^[\t\r\n]/.test(s))s="'"+s;
    return '"'+s.replaceAll('"','""')+'"';
  }
  function csv(rows){return rows.map(r=>r.map(csvCell).join(',')).join('\r\n')+'\r\n';}
  const columns=[...COUNTS,'mean_inference_ms','max_inference_ms'];
  const metrics=b=>[...COUNTS.map(k=>b[k]),mean(b)?.toFixed(2)??'',b.latencyCount?b.latencyMax.toFixed(2):''];
  function summaryCSV(s){
    return csv([['schema_version','session_id','start_utc','elapsed_seconds','end_reason',...columns],
      [s.version,s.id,new Date(s.startedAt).toISOString(),(s.elapsedMs/1000).toFixed(3),s.reason,...metrics(s.totals)]]);
  }
  function timelineCSV(s){
    return csv([['schema_version','session_id','bin_start_seconds','bin_end_seconds',...columns],
      ...s.bins.map((b,i)=>[s.version,s.id,(i*s.binMs/1000).toFixed(3),(Math.min((i+1)*s.binMs,s.elapsedMs)/1000).toFixed(3),...metrics(b)])]);
  }
  return {VERSION,MAX_SESSIONS,MAX_BINS,INITIAL_BIN_MS,Session,normalize,normalizeHistory,addSaved,samples,mean,summaryCSV,timelineCSV,csvCell};
});
