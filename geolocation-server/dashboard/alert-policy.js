'use strict';
(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory();
  else root.DriveSenseAlert=factory();
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  const MAX_AGE_MS=10000, REPEAT_MS=3000, ADAPTIVE_REPEAT_MS=2000, MIN_STREAK=3;
  class AlertPolicy {
    constructor(){this.reset();}
    reset(){this.observation=null;this.lastBeep=null;}
    observe(result,now){
      const age=result?.observation_age_seconds;
      const fresh=result?.observation_stale===false&&Number.isFinite(age)&&age>=0&&age*1000<=MAX_AGE_MS;
      this.observation=fresh?{state:result.state,streak:Number(result.consecutive_drowsy)||0,at:now-age*1000}:null;
      if(!this.isActive(now))this.lastBeep=null;
    }
    isActive(now){
      const o=this.observation;
      return !!o&&now>=o.at&&now-o.at<=MAX_AGE_MS&&o.state==='drowsy'&&o.streak>=MIN_STREAK;
    }
    tick(now,soundEnabled=true,repeatMs=REPEAT_MS){
      const active=this.isActive(now);
      if(!active||!soundEnabled){this.lastBeep=null;return {active,beep:false};}
      const interval=repeatMs===ADAPTIVE_REPEAT_MS?ADAPTIVE_REPEAT_MS:REPEAT_MS;
      const beep=this.lastBeep===null||now-this.lastBeep>=interval;
      if(beep)this.lastBeep=now;
      return {active,beep};
    }
  }
  return {AlertPolicy,MAX_AGE_MS,REPEAT_MS,ADAPTIVE_REPEAT_MS,MIN_STREAK};
});
