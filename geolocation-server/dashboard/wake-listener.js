'use strict';
(function(root,factory){
  const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.DriveSenseWake=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  // Only an initial, explicit English wake phrase can arm the next utterance.
  // No fuzzy matching of unrelated speech; all actions remain simulation only.
  const wake=/^\s*hey[\s,!.]+drive\s*sense\b[\s,!.:;?\-]*/i;
  class PhraseGate {
    constructor(windowMs=10000){this.windowMs=windowMs;this.until=0;}
    reset(){this.until=0;}
    consume(text,now){
      const value=String(text||'').trim();
      if(!value||value.length>500)return {type:'ignore'};
      const match=value.match(wake);
      if(match){
        const command=value.slice(match[0].length).trim();
        this.reset();
        if(command)return {type:'command',text:command};
        this.until=now+this.windowMs;return {type:'awake'};
      }
      if(this.until&&now<=this.until){this.reset();return {type:'command',text:value};}
      this.reset();return {type:'ignore'};
    }
    awake(now){return this.until>0&&now<=this.until;}
  }
  class UtteranceBuffer {
    constructor(rate,{threshold=.012,preRoll=.24,endSilence=.7,maxSeconds=7,minSpeech=.16}={}){
      this.rate=rate;this.threshold=threshold;this.preLimit=Math.round(rate*preRoll);this.endLimit=Math.round(rate*endSilence);
      this.limit=Math.round(rate*maxSeconds);this.minSpeech=Math.round(rate*minSpeech);this.reset();
    }
    reset(){this.pre=[];this.preSize=0;this.frames=[];this.size=0;this.voiced=0;this.silent=0;this.active=false;}
    push(chunk){
      if(!chunk?.length)return null;
      let power=0;for(const sample of chunk)power+=sample*sample;
      const speech=Math.sqrt(power/chunk.length)>=this.threshold;
      if(!this.active&&!speech){
        this.pre.push(chunk.slice());this.preSize+=chunk.length;
        while(this.preSize>this.preLimit&&this.pre.length){this.preSize-=this.pre.shift().length;}
        return null;
      }
      if(!this.active){this.active=true;this.frames=this.pre;this.size=this.preSize;this.pre=[];this.preSize=0;}
      const data=chunk.subarray(0,Math.max(0,this.limit-this.size));
      this.frames.push(data.slice());this.size+=data.length;
      if(speech){this.voiced+=data.length;this.silent=0;}else this.silent+=data.length;
      if(this.size<this.limit&&this.silent<this.endLimit)return null;
      let result=null;
      if(this.voiced>=this.minSpeech){
        result=new Float32Array(this.size);let offset=0;
        for(const frame of this.frames){result.set(frame,offset);offset+=frame.length;}
      }
      this.reset();return result;
    }
  }
  return {PhraseGate,UtteranceBuffer};
});
