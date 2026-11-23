'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const invoke = (name, ...args) => ipcRenderer.invoke(`fmg:${name}`, ...args);
function listen(name, listener) {
  const handler = (_event, value) => listener(value);
  ipcRenderer.on(`fmg:${name}`, handler);
  return () => ipcRenderer.removeListener(`fmg:${name}`, handler);
}
contextBridge.exposeInMainWorld('mapGeneratorDesktop', Object.freeze({
  openProject: () => invoke('open'),
  writeProject: (bytes, name, file) => invoke('write-project', bytes, name, file),
  writeExport: (bytes, name) => invoke('write-export', bytes, name),
  releaseFile: (file) => ipcRenderer.send('fmg:release', file),
  onMenuCommand: (listener) => listen('menu', listener),
  onCloseRequest: (listener) => listen('close', listener),
  editText: (action) => ipcRenderer.send('fmg:edit', action),
  setDocumentState: (state) => ipcRenderer.send('fmg:state', state),
  ready: () => ipcRenderer.send('fmg:ready'),
  requestCloseDecision: (id, dirty) => invoke('close-decision', id, dirty),
  completeClose: (id, allow) => ipcRenderer.send('fmg:close-complete', id, allow),
}));
