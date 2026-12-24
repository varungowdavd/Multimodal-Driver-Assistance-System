'use strict';
const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('driveSenseHistory',{
  load:()=>ipcRenderer.invoke('analytics:load'),
  save:value=>ipcRenderer.invoke('analytics:save',value)
});
