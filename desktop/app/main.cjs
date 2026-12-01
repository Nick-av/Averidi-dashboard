'use strict';

const { app, BrowserWindow, protocol, session, net, dialog } = require('electron');
const path = require('node:path');

protocol.registerSchemesAsPrivileged([{
  scheme: 'averidi',
  privileges: { standard: true, secure: true, supportFetchAPI: true }
}]);

let runtime;
let mainWindow;
let quitting = false;
let shutdownPromise;

function requiredEnvironment(name) {
  const value = process.env[name];
  if (!value || !value.trim()) throw new Error('DESKTOP_SHELL_CONFIGURATION_INCOMPLETE');
  return value;
}

async function startRuntime() {
  const { startDesktopApplication } = await import('./orchestrator.mjs');
  return startDesktopApplication({
    userDataPath: app.getPath('userData'),
    applicationRoot: path.resolve(requiredEnvironment('AVERIDI_DASHBOARD_RUNTIME_ROOT')),
    nodeExecutable: path.resolve(requiredEnvironment('AVERIDI_NODE_EXECUTABLE')),
    databaseUrl: requiredEnvironment('DASHBOARD_DATABASE_URL'),
    sessionSecret: requiredEnvironment('DASHBOARD_SESSION_SECRET'),
    releaseMode: requiredEnvironment('DASHBOARD_RELEASE_MODE')
  });
}

function createMainWindow() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.focus();
    return mainWindow;
  }
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 940,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    backgroundColor: '#f5f7fb',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true
    }
  });
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, target) => {
    try {
      const url = new URL(target);
      if (url.protocol !== 'averidi:' || url.hostname !== 'app') event.preventDefault();
    } catch { event.preventDefault(); }
  });
  mainWindow.once('ready-to-show', () => mainWindow?.show());
  mainWindow.on('closed', () => { mainWindow = null; });
  void mainWindow.loadURL(runtime.applicationOrigin);
  return mainWindow;
}

async function shutdown() {
  if (shutdownPromise) return shutdownPromise;
  shutdownPromise = (async () => {
    try { await runtime?.stop(); } finally { runtime = null; }
  })();
  return shutdownPromise;
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => mainWindow?.focus());
  app.whenReady().then(async () => {
    try {
      runtime = await startRuntime();
      const { createDesktopProtocolHandler } = await import('./protocol-proxy.mjs');
      await protocol.handle('averidi', createDesktopProtocolHandler({
        port: runtime.ports.webPort,
        fetchImpl: (url, options) => net.fetch(url, options)
      }));
      session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
      session.defaultSession.setPermissionCheckHandler(() => false);
      createMainWindow();
      app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
      });
    } catch {
      dialog.showErrorBox(
        'Averidi Dashboard could not start',
        'The local Dashboard services are not ready. Check the desktop runtime configuration and local database, then try again.'
      );
      app.quit();
    }
  });
  app.on('before-quit', event => {
    if (quitting) return;
    event.preventDefault();
    quitting = true;
    void shutdown().finally(() => app.quit());
  });
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
