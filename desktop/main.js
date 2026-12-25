'use strict';
const {app,BrowserWindow,Menu,dialog,session,ipcMain}=require('electron');
const path=require('node:path');
const {createLauncher}=require('./launcher');
const {createAnalyticsStore}=require('./analytics-store');

const root=path.resolve(__dirname,'..');
let windowRef, gateway, launcher, closing=false;
let appOrigin='';
function belongs(url){try{return new URL(url).origin===appOrigin;}catch{return false;}}
const locked=app.requestSingleInstanceLock();
if(!locked)app.quit();
else {
  app.on('second-instance',()=>{if(windowRef){if(windowRef.isMinimized())windowRef.restore();windowRef.focus();}});
  app.whenReady().then(async()=>{
    try{
      Menu.setApplicationMenu(null);
      const {createDashboardServer}=require('../geolocation-server/dashboard-server');
      gateway=createDashboardServer();
      const port=await gateway.start(0);
      appOrigin='http://127.0.0.1:'+port;
      launcher=createLauncher(root,{write:text=>process.stdout.write(text+'\n')});
      const localSession=session.fromPartition('drivesense-local');
      // Camera/microphone requests must originate from the local cockpit's
      // top-level frame. The user sees a native consent dialog on first use.
      const allowedMedia=new Set();
      const topLevel=(wc,details)=>!!wc&&wc===windowRef?.webContents&&details?.isMainFrame!==false&&belongs(wc.getURL());
      localSession.setPermissionCheckHandler((wc,permission,requestingOrigin,details)=>{
        if(permission!=='media'||!topLevel(wc,details)||!belongs(requestingOrigin))return false;
        return allowedMedia.has(details?.mediaType);
      });
      localSession.setPermissionRequestHandler(async(wc,permission,callback,details)=>{
        try{
          const types=details?.mediaTypes||[];
          if(permission!=='media'||!topLevel(wc,details)||!belongs(details?.requestingUrl||wc.getURL())||
             !types.length||types.some(t=>t!=='video'&&t!=='audio'))return callback(false);
          const missing=types.filter(t=>!allowedMedia.has(t));
          if(!missing.length)return callback(true);
          const name=missing.includes('video')&&missing.includes('audio')?'camera and microphone':missing.includes('video')?'camera':'microphone';
          const result=await dialog.showMessageBox(windowRef,{type:'question',title:'DriveSense media permission',message:'Allow local '+name+' access?',
            detail:'Stationary research demonstration only. Media is processed locally and is not saved by DriveSense.',
            buttons:['Allow for this app session','Deny'],defaultId:1,cancelId:1,noLink:true});
          if(result.response===0){missing.forEach(t=>allowedMedia.add(t));callback(true);}else callback(false);
        }catch{callback(false);}
      });
      const history=createAnalyticsStore(path.join(app.getPath('userData'),'research'));
      function assertAnalyticsSender(event){
        const frame=event.senderFrame;
        if(!windowRef||event.sender!==windowRef.webContents||!frame||
           frame!==windowRef.webContents.mainFrame||!belongs(frame.url))throw new Error('Unauthorized history request.');
      }
      ipcMain.handle('analytics:load',event=>{assertAnalyticsSender(event);return history.load();});
      ipcMain.handle('analytics:save',(event,value)=>{assertAnalyticsSender(event);history.save(value);return true;});
      windowRef=new BrowserWindow({title:'DriveSense — Research cockpit',width:1440,height:960,minWidth:940,minHeight:650,
        backgroundColor:'#121310',autoHideMenuBar:true,webPreferences:{partition:'drivesense-local',preload:path.join(__dirname,'analytics-preload.js'),nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true,backgroundThrottling:false}});
      windowRef.webContents.setWindowOpenHandler(()=>({action:'deny'}));
      windowRef.webContents.on('will-navigate',(event,url)=>{if(!belongs(url))event.preventDefault();});
      windowRef.webContents.on('will-attach-webview',event=>event.preventDefault());
      windowRef.on('closed',()=>{windowRef=null;});
      await windowRef.loadURL(appOrigin+'/');
      launcher.start().then(results=>{
        const unavailable=results.filter(r=>r.status==='unavailable');
        if(unavailable.length&&windowRef&&!closing)dialog.showMessageBox(windowRef,{type:'warning',title:'Some local models are unavailable',
          message:'DriveSense opened, but some services could not start.',detail:unavailable.map(r=>r.error).join('\n\n')});
      });
    }catch(error){
      dialog.showErrorBox('Unable to open DriveSense',error.message+'\n\nCheck desktop and geolocation-server npm dependencies.');
      app.quit();
    }
  });
  app.on('window-all-closed',()=>app.quit());
  app.on('before-quit',event=>{
    if(closing)return;
    closing=true;event.preventDefault();launcher?.stop();
    Promise.race([gateway?.close()||Promise.resolve(),new Promise(resolve=>setTimeout(resolve,1500))]).finally(()=>app.quit());
  });
}
