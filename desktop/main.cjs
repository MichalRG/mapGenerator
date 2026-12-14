'use strict';
const { app, BrowserWindow, protocol, ipcMain, dialog, Menu, shell } = require('electron');
const path = require('node:path');
const { APP_URL, serveApp } = require('./app-protocol.cjs');
const { ProjectFiles } = require('./file-access.cjs');
const { trustedSender, exactRecord, installMenus, WindowActions } = require('./window-actions.cjs');
const KOFI_URL = 'https://ko-fi.com/michalrg';

protocol.registerSchemesAsPrivileged([{
  scheme: 'app',
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
}]);

let window;
const handles = [];
const listeners = [];

function createWindow() {
  if (window && !window.isDestroyed()) { window.focus(); return; }
  window = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1024, minHeight: 700,
    title: 'Fantasy Map Generator',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true,
      webviewTag: false,
    },
  });
  const current = window;
  const contents = current.webContents;
  const files = new ProjectFiles(dialog, current);
  const actions = new WindowActions(current, app, dialog);
  contents.on('will-navigate', (event) => event.preventDefault());
  contents.on('will-redirect', (event) => event.preventDefault());
  contents.on('will-attach-webview', (event) => event.preventDefault());
  contents.setWindowOpenHandler(({ url }) => {
    if (url === KOFI_URL) {
      void shell.openExternal(KOFI_URL).catch(() => console.warn('Could not open Ko-fi.'));
    }
    return { action: 'deny' };
  });
  contents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  contents.session.setPermissionCheckHandler(() => false);
  contents.session.on('will-download', (event) => event.preventDefault());
  contents.on('page-title-updated', (event) => event.preventDefault());

  const handle = (name, count, operation) => {
    const channel = `fmg:${name}`;
    handles.push(channel);
    ipcMain.handle(channel, async (event, ...args) => {
      if (!trustedSender(event, current) || args.length !== count) throw new Error('invalid desktop request');
      try { return await operation(...args); }
      catch (error) {
        const safe = /^(invalid |file bytes must |the desktop file limit |the file is larger |the file could not |the project reference |too many pending |choose a JSON |expired close |the window is closed)/;
        throw new Error(safe.test(error.message) ? error.message : 'the desktop operation failed');
      }
    });
  };
  const listen = (name, count, operation) => {
    const channel = `fmg:${name}`;
    const listener = (event, ...args) => {
      if (!trustedSender(event, current) || args.length !== count) return;
      try { operation(...args); }
      catch { console.warn('Invalid desktop notification refused.'); }
    };
    ipcMain.on(channel, listener);
    listeners.push([channel, listener]);
  };

  handle('open', 0, () => files.open());
  handle('write-project', 3, (bytes, name, reference) => files.write(bytes, name, reference, true));
  handle('write-export', 2, (bytes, name) => files.write(bytes, name, undefined, false));
  handle('close-decision', 2, (id, dirty) => actions.decide(id, dirty));
  listen('release', 1, (ref) => files.release(ref));
  listen('edit', 1, (action) => {
    if (action !== 'undo' && action !== 'redo') throw new Error('invalid edit action');
    contents[action]();
  });
  listen('state', 1, (state) => {
    if (!exactRecord(state, ['title', 'dirty']) || typeof state.title !== 'string' ||
        state.title.length > 200 ||
        typeof state.dirty !== 'boolean') throw new Error('invalid document state');
    const title = state.title.replace(/[\x00-\x1f\x7f-\x9f]/g, ' ');
    current.setTitle(`${state.dirty ? '\u2022 ' : ''}${title || 'Fantasy Map Generator'}`);
  });
  listen('ready', 0, () => { actions.ready = true; });
  listen('close-complete', 2, (id, allow) => actions.complete(id, allow));
  installMenus(Menu, app, current, (command) => {
    if (actions.ready && !current.isDestroyed()) contents.send('fmg:menu', command);
  });
  current.once('closed', () => {
    files.dispose();
    for (const channel of handles.splice(0)) ipcMain.removeHandler(channel);
    for (const [channel, listener] of listeners.splice(0)) ipcMain.removeListener(channel, listener);
  });
  void current.loadURL(APP_URL).catch(() => {
    dialog.showErrorBox('Could not open the editor', 'The packaged editor could not be loaded. Build the Angular app before launching.');
  });
}

app.whenReady().then(() => {
  protocol.handle('app', (request) => serveApp(request, path.join(app.getAppPath(), 'dist/map-generator/browser')));
  createWindow();
  app.on('activate', createWindow);
});
app.on('window-all-closed', () => app.quit());
