'use strict';
const { randomUUID } = require('node:crypto');
const { isAppUrl } = require('./app-protocol.cjs');

function trustedSender(event, window) {
  return !window.isDestroyed() && event.sender === window.webContents &&
    event.senderFrame === window.webContents.mainFrame && isAppUrl(event.senderFrame.url);
}

function exactRecord(value, keys) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

function installMenus(Menu, app, window, send) {
  const action = (label, command, accelerator) => ({
    label, accelerator, click: () => send(command),
  });
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: 'appMenu' },
    { label: 'File', submenu: [
      action('New', 'new', 'CmdOrCtrl+N'), action('Open\u2026', 'open', 'CmdOrCtrl+O'),
      action('Save', 'save', 'CmdOrCtrl+S'), action('Save As\u2026', 'save-as', 'CmdOrCtrl+Shift+S'),
      { type: 'separator' }, action('Export\u2026', 'export'),
      { type: 'separator' }, { role: 'close' },
    ] },
    { label: 'Edit', submenu: [
      action('Undo', 'undo', 'CmdOrCtrl+Z'), action('Redo', 'redo', 'CmdOrCtrl+Shift+Z'),
      { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' },
      { role: 'pasteAndMatchStyle' }, { role: 'delete' }, { role: 'selectAll' },
    ] },
    { label: 'View', submenu: [
      { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' },
      { type: 'separator' }, { role: 'togglefullscreen' },
    ] },
    { role: 'windowMenu' },
  ]));
}

class WindowActions {
  constructor(window, app, dialog) {
    this.window = window;
    this.app = app;
    this.dialog = dialog;
    this.ready = false;
    this.pending = null;
    this.quitting = false;
    this.resuming = false;
    this.beforeQuit = (event) => {
      if (this.resuming || this.window.isDestroyed()) return;
      event.preventDefault();
      this.quitting = true;
      this.window.close();
    };
    app.on('before-quit', this.beforeQuit);
    window.on('close', (event) => {
      if (this.resuming) { this.resuming = false; return; }
      if (!this.ready) return;
      event.preventDefault();
      if (this.pending) return;
      this.pending = { id: randomUUID(), decision: null, asked: false };
      window.webContents.send('fmg:close', this.pending.id);
    });
    window.once('closed', () => app.removeListener('before-quit', this.beforeQuit));
  }

  async decide(id, dirty) {
    const request = this.pending;
    if (typeof id !== 'string' || typeof dirty !== 'boolean' || !request ||
        request.id !== id || request.asked) throw new Error('invalid close request');
    request.asked = true;
    let decision = 'discard';
    if (dirty) {
      const { response } = await this.dialog.showMessageBox(this.window, {
        type: 'warning', message: 'Save changes to this map before closing?',
        buttons: ['Save', "Don\u2019t Save", 'Cancel'], defaultId: 0, cancelId: 2,
        noLink: true,
      });
      decision = ['save', 'discard', 'cancel'][response] ?? 'cancel';
    }
    if (this.pending !== request) throw new Error('expired close request');
    request.decision = decision;
    return decision;
  }

  complete(id, allow) {
    const request = this.pending;
    if (typeof id !== 'string' || typeof allow !== 'boolean' || !request ||
        request.id !== id) return;
    if (allow && request.decision !== 'save' && request.decision !== 'discard') return;
    this.pending = null;
    if (!allow) { this.quitting = false; return; }
    this.resuming = true;
    if (this.quitting) this.app.quit();
    else this.window.close();
  }
}

module.exports = { trustedSender, exactRecord, installMenus, WindowActions };
