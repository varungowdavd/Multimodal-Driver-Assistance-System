'use strict';
(function(root){
  const MAX_GAP=500,MAX_PAIR_AGE=5000,MAX_LIVE_AGE=1500;
  const finite=n=>typeof n==='number'&&Number.isFinite(n);
  function validate(raw,w,h){
    if(!raw||raw.ok!==true||raw.face_count!==1||raw.image_shape?.width!==w||raw.image_shape?.height!==h)return null;
    const f=raw.features,b=f?.face_box;
    if(!f||!finite(f.ear)||f.ear<0||!finite(f.mar)||f.mar<0||
       !Array.isArray(b)||b.length!==4||!b.every(finite)||!(b[0]>=0&&b[0]<b[2]&&b[2]<=w&&b[1]>=0&&b[1]<b[3]&&b[3]<=h))return null;
    const pose=Array.isArray(f.pose)&&f.pose.length===3&&f.pose.every(finite)?f.pose:null;
    return {ear:f.ear,mar:f.mar,face_box:[...b],pose};
  }
  class Tracker{
    constructor(){this.reset();}
    reset(){this.last=null;this.eye=null;this.mouth=null;this.blinks=[];this.mouths=[];this.version=0;}
    observe(t,f){
      if(!finite(t)||this.last!==null&&t<=this.last)return null;
      this.blinks=this.blinks.filter(x=>t-x<=60000);
      this.mouths=this.mouths.filter(x=>t-x<=60000);
      if(this.last===null||t-this.last>MAX_GAP){this.eye=this.mouth=null;this.version++;}
      this.last=t;
      if(!f){this.eye=this.mouth=null;this.version++;return null;}
      if(f.ear<.20){if(this.eye===null)this.eye=t;}
      else if(this.eye!==null){const d=t-this.eye;if(d>=80&&d<=500)this.blinks.push(t);this.eye=null;}
      if(f.mar>.45){if(this.mouth===null)this.mouth=t;}
      else if(this.mouth!==null){if(t-this.mouth>=1000)this.mouths.push(t);this.mouth=null;}
      return {...f,eyeSeconds:this.eye===null?0:(t-this.eye)/1000,mouthSeconds:this.mouth===null?0:(t-this.mouth)/1000,
        blinkCount:this.blinks.length,mouthCount:this.mouths.length};
    }
  }
  function compare(pair,result,now,version){
    const unknown=reason=>({state:'unknown',reason});
    if(!pair||!finite(now)||!finite(pair.time)||now-pair.time<0||now-pair.time>MAX_PAIR_AGE||pair.version!==version)return unknown('No fresh synchronized frame.');
    if(result?.ok!==true||result.observation_stale||result.image_shape?.width!==pair.width||result.image_shape?.height!==pair.height||!Array.isArray(result.detections))return unknown('YOLO evidence unavailable or frame mismatch.');
    const b=pair.metrics.face_box,accepted=[];
    for(const d of result.detections){
      if(!finite(d.confidence)||d.confidence<0||d.confidence>1)return unknown('Invalid YOLO confidence.');
      if(d.confidence<.50)continue;
      if(!['awake','drowsy'].includes(d.class_name)||!d.bbox)return unknown('Unrecognized YOLO detection.');
      const {x1,y1,x2,y2}=d.bbox;
      if(![x1,y1,x2,y2].every(finite)||!(0<=x1&&x1<x2&&x2<=pair.width&&0<=y1&&y1<y2&&y2<=pair.height))return unknown('Invalid detection geometry.');
      const x=(x1+x2)/2,y=(y1+y2)/2;
      if(x<b[0]||x>b[2]||y<b[1]||y>b[3])return unknown('Detection not associated with landmark face.');
      accepted.push(d);
    }
    if(accepted.length!==1)return unknown('Missing or ambiguous YOLO detection.');
    const d=accepted[0],m=pair.metrics;
    let state='mixed',reason='YOLO and eye-closure evidence do not align.';
    if(d.class_name==='drowsy'&&m.eyeSeconds>=.8){state='aligned_closure';reason='YOLO drowsy prediction and sustained sampled eye closure agree.';}
    else if(d.class_name==='awake'&&m.eyeSeconds===0&&m.ear>=.20){state='aligned_open';reason='YOLO awake prediction and open-eye measurement agree.';}
    return {state,reason,label:d.class_name,confidence:d.confidence,ear:m.ear,closure:m.eyeSeconds,time:pair.time};
  }
  if(typeof module!=='undefined')module.exports={Tracker,validate,compare,MAX_PAIR_AGE,MAX_LIVE_AGE};
  else root.DriveSenseFeatures={Tracker,validate,compare,MAX_PAIR_AGE,MAX_LIVE_AGE};
})(typeof window!=='undefined'?window:globalThis);
