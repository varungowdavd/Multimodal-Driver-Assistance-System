'use strict';
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.DriveSenseFusion=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  const BASE_MAX_MS=10000, JOIN_MAX_MS=2500, STANDARD_MS=3000, ADAPTIVE_MS=2000;
  const finite=n=>typeof n==='number'&&Number.isFinite(n);
  const fresh=(at,now,max)=>finite(at)&&finite(now)&&now>=at&&now-at<=max;
  // Canonical scalar snapshot; the caller passes only the reused, exact-frame
  // comparison. Never retain the JPEG, landmark points, or rotation matrices.
  function capture(result,evidence,pair,now){
    const age=result?.observation_age_seconds;
    const state=result?.observation_stale===false&&['awake','drowsy'].includes(result?.state)&&finite(age)&&age>=0&&age*1000<=BASE_MAX_MS&&finite(now)?result.state:'unknown';
    const baseAt=state==='unknown'?null:now-age*1000;
    let exact=null;
    if(state!=='unknown'&&pair&&evidence&&fresh(pair.time,now,JOIN_MAX_MS)&&fresh(baseAt,now,JOIN_MAX_MS)&&evidence.time===pair.time&&
       result.ok===true&&evidence.label===state&&finite(evidence.confidence)&&evidence.confidence>=.6&&evidence.confidence<=1&&
       finite(evidence.ear)&&evidence.ear>=0&&finite(evidence.closure)&&evidence.closure>=0&&
       Number.isInteger(pair.epoch)&&Number.isInteger(pair.version)){
      const category=evidence.state==='aligned_open'&&state==='awake'&&evidence.ear>=.20&&evidence.closure===0?'open':
        evidence.state==='aligned_closure'&&state==='drowsy'&&evidence.ear<.20&&evidence.closure>=.8?'closure':
        evidence.state==='mixed'?'mixed':null;
      if(category){
        const p=pair.orientation;
        const orientation=p&&Number.isInteger(p.generation)&&['neutral','deviation','sustained'].includes(p.state)?{state:p.state,generation:p.generation}:null;
        exact={category,at:pair.time,epoch:pair.epoch,version:pair.version,ear:evidence.ear,closure:evidence.closure,confidence:evidence.confidence,orientation};
      }
    }
    return {state,baseAt,exact};
  }
  function evaluate(sample,now,context={}){
    const active=context.active===true, warning=active&&context.warning===true;
    const base=active&&sample&&['awake','drowsy'].includes(sample.state)&&fresh(sample.baseAt,now,BASE_MAX_MS)?sample.state:'unknown';
    const joined=sample?.exact;
    const pair=base!=='unknown'&&context.features===true&&joined&&fresh(joined.at,now,JOIN_MAX_MS)&&fresh(sample.baseAt,now,JOIN_MAX_MS)&&
      joined.epoch===context.epoch&&joined.version===context.version?joined:null;
    const category=base==='unknown'?'unknown':pair?pair.category:'baseline';
    const orientation=pair?.orientation&&context.reference===true&&pair.orientation.generation===context.orientationGeneration?
      pair.orientation.state:'unknown';
    const adaptive=warning&&base==='drowsy'&&category==='closure'&&context.optIn===true;
    const repeatMs=adaptive?ADAPTIVE_MS:STANDARD_MS;
    let title='Waiting for observations',message='No fresh model evidence. Unknown does not mean awake.',tone='unknown';
    if(!active){title='Monitoring inactive';message='Start a stationary monitoring session to compare evidence.';tone='inactive';}
    else if(warning){
      title=category==='closure'?'Corroborated fatigue warning':'Baseline fatigue warning';tone='warning';
      message=category==='closure'?'Fresh same-frame YOLO and sampled eye closure agree.':
        category==='mixed'?'Paired evidence differs; the original fatigue warning remains active.':
        'Paired corroboration unavailable; the original fatigue warning remains active.';
    }else if(category==='closure'){title='Closure agreement observed';message='YOLO and sampled eye closure agree. Original fatigue streak trigger has not activated.';tone='review';}
    else if(category==='mixed'){title='Mixed paired evidence';message='YOLO and eye-closure measurements differ. No new warning is triggered by this comparison.';tone='review';}
    else if(category==='open'){title='Open-eye agreement observed';message='The paired model and open-eye measurement agree; this is not a safety assessment.';tone='observation';}
    else if(category==='baseline'){title='Single-source observation';message='No fresh, associated same-frame facial comparison. Only the original YOLO observation is shown.';tone='observation';}
    if(pair&&orientation==='sustained')message+=' The paired frame also has sustained reference-pose deviation.';
    return {active,warning,category,base,orientation,adaptive,repeatMs,title,message,tone,
      related:!!pair,pairAge:pair?now-pair.at:null,ear:pair?.ear??null,closure:pair?.closure??null};
  }
  return {capture,evaluate,BASE_MAX_MS,JOIN_MAX_MS,STANDARD_MS,ADAPTIVE_MS};
});
