'use strict';
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.DriveSenseOrientation=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  // Demonstration parameters, not calibrated driving or medical thresholds.
  const CONFIG=Object.freeze({calibrationMs:2000,calibrationSamples:6,stableDegrees:8,calibrationTimeoutMs:15000,maxGapMs:750,maxAgeMs:1500,referenceLossMs:5000,enterDegrees:25,exitDegrees:15,sustainedMs:2000});
  const RAD=Math.PI/180,EPS=1e-7;
  const validTime=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0;
  // Feature service emits XYZ Euler angles (Rz * Ry * Rx). Convert back to a
  // rotation matrix, avoiding Euler wrap-around and axis-specific assumptions.
  function rotation(angles){
    if(!Array.isArray(angles)||angles.length!==3||angles.some(x=>typeof x!=='number'||!Number.isFinite(x)||Math.abs(x)>180)||Math.abs(angles[1])>90)return null;
    const [x,y,z]=angles.map(a=>a*RAD);
    const [cx,cy,cz]=[Math.cos(x),Math.cos(y),Math.cos(z)], [sx,sy,sz]=[Math.sin(x),Math.sin(y),Math.sin(z)];
    return [cz*cy,cz*sy*sx-sz*cx,cz*sy*cx+sz*sx,sz*cy,sz*sy*sx+cz*cx,sz*sy*cx-cz*sx,-sy,cy*sx,cy*cx];
  }
  function distance(a,b){
    // trace(Ra^T Rb) = Frobenius inner product.
    const trace=a.reduce((sum,v,i)=>sum+v*b[i],0);
    const cosine=Math.min(1,Math.max(-1,(trace-1)/2));
    return Math.acos(cosine)/RAD;
  }
  function representative(samples){
    // Observed medoid, bounded to at most 64 calibration samples.
    let best=samples[0].matrix,score=Infinity;
    for(const candidate of samples){
      const total=samples.reduce((n,s)=>n+distance(candidate.matrix,s.matrix),0);
      if(total<score){best=candidate.matrix;score=total;}
    }
    return best;
  }
  class Monitor{
    constructor(){this.episodes=0;this.reset();}
    reset(reason='Calibrate a stationary reference pose to begin.'){
      this.reference=null;this.calibration=null;this.lastCapture=null;this.lastValid=null;this.minimumCapture=0;
      this.since=null;this.episodeActive=false;this.angle=null;this.state='idle';this.reason=reason;this.durationMs=0;
    }
    begin(now){
      if(!validTime(now))return;
      this.reset('Hold your head still in a comfortable reference pose.');
      this.calibration={started:now,samples:[]};this.minimumCapture=now;this.state='calibrating';
    }
    clearDeviation(){this.since=null;this.episodeActive=false;this.durationMs=0;this.angle=null;}
    loseReference(){
      this.reference=null;this.lastValid=null;this.clearDeviation();this.state='unknown';
      this.reason='Usable facial evidence was absent for 5 seconds. Calibrate a new reference.';
    }
    snapshot(){
      const samples=this.calibration?.samples||[];
      const span=samples.length>1?samples.at(-1).time-samples[0].time:0;
      return {state:this.state,reason:this.reason,angle:this.angle,durationMs:this.durationMs,episodes:this.episodes,
        hasReference:!!this.reference,calibrating:!!this.calibration,
        progress:this.reference?1:this.calibration?Math.min(1,span/CONFIG.calibrationMs,samples.length/CONFIG.calibrationSamples):0};
    }
    tick(now){
      if(!validTime(now))return this.snapshot();
      if(this.calibration){
        if(now-this.calibration.started>=CONFIG.calibrationTimeoutMs){
          this.calibration=null;this.state='idle';this.reason='Calibration timed out. Use a stable pose with one visible face, then retry.';
        }else if(this.lastCapture!==null&&now-this.lastCapture>CONFIG.maxAgeMs){
          this.calibration.samples=[];this.reason='Waiting for fresh facial observations.';
        }
      }else if(this.reference&&this.lastValid!==null){
        if(now-this.lastValid>CONFIG.referenceLossMs)this.loseReference();
        else if(now-this.lastValid>CONFIG.maxAgeMs){
          this.clearDeviation();this.state='unknown';this.reason='Facial orientation evidence expired.';
        }
      }
      return this.snapshot();
    }
    observe(capture,received,pose){
      const none={sample:null,event:false};
      if(!validTime(capture)||!validTime(received)||received<capture||capture<this.minimumCapture||
        this.lastCapture!==null&&capture<=this.lastCapture)return {...none,view:this.snapshot()};
      // The timer never creates a sample or an event. It may expire evidence.
      this.tick(received);
      const gap=this.lastCapture!==null&&capture-this.lastCapture>CONFIG.maxGapMs;
      this.lastCapture=capture;
      const matrix=received-capture<=CONFIG.maxAgeMs?rotation(pose):null;
      if(this.calibration){
        let samples=this.calibration.samples;
        if(!matrix){this.calibration.samples=[];this.reason='One fresh, usable face is required to calibrate.';return {...none,view:this.snapshot()};}
        if(gap||samples.some(s=>distance(s.matrix,matrix)>CONFIG.stableDegrees)){
          samples=[];this.calibration.samples=samples;this.reason='Pose changed or observations were interrupted. Hold still.';
        }
        samples.push({matrix,time:capture});
        if(samples.length>64)samples.shift();
        if(samples.length>=CONFIG.calibrationSamples&&capture-samples[0].time>=CONFIG.calibrationMs){
          this.reference=representative(samples);this.calibration=null;this.lastValid=capture;this.angle=distance(this.reference,matrix);
          this.state='neutral';this.reason='Reference ready. Orientation is within the demonstration range.';
        }
        return {...none,view:this.snapshot()};
      }
      if(!this.reference)return {...none,view:this.snapshot()};
      if(!matrix){
        this.clearDeviation();this.state='unknown';this.reason='Face missing, ambiguous, stale or orientation unavailable.';
        return {sample:'unknown',event:false,view:this.snapshot()};
      }
      if(gap||this.lastValid!==null&&capture-this.lastValid>CONFIG.maxGapMs)this.clearDeviation();
      this.lastValid=capture;
      this.angle=distance(this.reference,matrix);
      let event=false;
      const deviated=this.since!==null?this.angle>CONFIG.exitDegrees+EPS:this.angle>=CONFIG.enterDegrees-EPS;
      if(!deviated){
        this.since=null;this.episodeActive=false;this.durationMs=0;this.state='neutral';
        this.reason='Orientation within the reference range.';
      }else{
        if(this.since===null)this.since=capture;
        this.durationMs=capture-this.since;
        if(this.durationMs>=CONFIG.sustainedMs){
          this.state='sustained';this.reason='Sustained head-orientation deviation observed. Gaze and distraction are not established.';
          if(!this.episodeActive){this.episodes++;this.episodeActive=true;event=true;}
        }else{this.state='deviation';this.reason='Deviation candidate; waiting for continuous fresh samples.';}
      }
      return {sample:deviated?'deviation':'neutral',event,view:this.snapshot()};
    }
  }
  return {CONFIG,rotation,distance,Monitor};
});
