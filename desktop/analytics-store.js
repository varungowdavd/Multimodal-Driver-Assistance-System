'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const A=require('../geolocation-server/dashboard/session-analytics');
const LIMIT=2*1024*1024;
function createAnalyticsStore(directory){
  const filename=path.join(directory,'analytics-v1.json');
  return {
    load(){
      if(!fs.existsSync(filename))return [];
      if(fs.statSync(filename).size>LIMIT)throw new Error('Saved analytics file exceeds size limit.');
      const value=JSON.parse(fs.readFileSync(filename,'utf8'));
      if(!Array.isArray(value)||value.length>A.MAX_SESSIONS||value.some(s=>!A.normalize(s)))throw new Error('Saved analytics file is invalid.');
      return A.normalizeHistory(value);
    },
    save(value){
      if(!Array.isArray(value)||value.length>A.MAX_SESSIONS||value.some(s=>!A.normalize(s)))throw new Error('Invalid analytics history.');
      const data=JSON.stringify(A.normalizeHistory(value));
      if(Buffer.byteLength(data)>LIMIT)throw new Error('Analytics history exceeds size limit.');
      fs.mkdirSync(directory,{recursive:true});
      const temp=filename+'.'+crypto.randomUUID()+'.tmp';
      try{fs.writeFileSync(temp,data,{flag:'wx',mode:0o600});fs.renameSync(temp,filename);}
      finally{if(fs.existsSync(temp))fs.unlinkSync(temp);}
    }
  };
}
module.exports={createAnalyticsStore};
