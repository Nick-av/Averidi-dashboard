'use strict';

const { app, BrowserWindow, protocol, session, net, dialog, safeStorage, Menu } = require('electron');
const path = require('node:path');
const { readFileSync } = require('node:fs');

protocol.registerSchemesAsPrivileged([{
  scheme: 'averidi',
  privileges: { standard: true, secure: true, supportFetchAPI: true }
}]);

let runtime;
let updateManager;
let mainWindow;
let quitting = false;
let shutdownPromise;

function requiredEnvironment(name) {
  const value = process.env[name];
  if (!value || !value.trim()) throw new Error('DESKTOP_SHELL_CONFIGURATION_INCOMPLETE');
  return value;
}

function platformPostgresDirectory() {
  if (process.platform === 'win32' && process.arch === 'x64') return 'windows-x64';
  if (process.platform === 'darwin' && process.arch === 'x64') return 'darwin-x64';
  if (process.platform === 'darwin' && process.arch === 'arm64') return 'darwin-arm64';
  throw new Error('DESKTOP_DATABASE_UNSUPPORTED_PLATFORM');
}

function desktopLicensePublicKey() {
  if (process.env.AVERIDI_DESKTOP_LICENSE_PUBLIC_KEY) return process.env.AVERIDI_DESKTOP_LICENSE_PUBLIC_KEY;
  if (app.isPackaged) {
    try { return readFileSync(path.join(process.resourcesPath, 'averidi-license-public.pem'), 'utf8'); }
    catch { throw new Error('DESKTOP_LICENSE_PUBLIC_KEY_MISSING'); }
  }
  return '';
}

async function startRuntime() {
  const { startDesktopApplication } = await import('./orchestrator.mjs');
  const applicationRoot = app.isPackaged
    ? path.join(process.resourcesPath, 'dashboard')
    : path.resolve(__dirname, '../..');
  const runtimeResourceRoot = applicationRoot;
  const nodeExecutable = app.isPackaged
    ? path.join(process.resourcesPath, 'node', process.platform === 'win32' ? 'node.exe' : 'bin/node')
    : path.resolve(requiredEnvironment('AVERIDI_NODE_EXECUTABLE'));
  const binaryDirectory = app.isPackaged
    ? path.join(process.resourcesPath, 'postgres', platformPostgresDirectory(), 'native', 'bin')
    : path.join(__dirname, 'node_modules', '@embedded-postgres', platformPostgresDirectory(), 'native', 'bin');
  return startDesktopApplication({
    userDataPath: app.getPath('userData'),
    runtimeResourceRoot,
    applicationRoot,
    nodeExecutable,
    binaryDirectory,
    safeStorage,
    licensePublicKey: desktopLicensePublicKey(),
    releaseMode: process.env.DASHBOARD_RELEASE_MODE || 'GENERAL'
  });
}

async function initializeDesktopUpdates() {
  if (!app.isPackaged) return;
  const { autoUpdater } = require('electron-updater');
  const { createDesktopUpdateManager, hasSecureUpdateFeed } = await import('./update-manager.mjs');
  if (process.platform === 'win32') {
    const { verifyWindowsUpdateSignature } = await import('./windows-update-signature.mjs');
    autoUpdater.verifyUpdateCodeSignature = verifyWindowsUpdateSignature;
  }
  autoUpdater.logger = console;
  const checkItem = {
    label: 'Check for Updates…',
    click: () => { void updateManager?.checkForUpdates({ interactive: true }); }
  };
  const installItem = {
    label: 'Install Update and Restart',
    enabled: false,
    click: () => { void updateManager?.installDownloadedUpdate(); }
  };
  updateManager = createDesktopUpdateManager({
    app,
    autoUpdater,
    dialog,
    feedConfigured: hasSecureUpdateFeed(process.resourcesPath),
    onStateChange: state => {
      checkItem.enabled = !['checking', 'downloading', 'installing'].includes(state.status);
      checkItem.label = state.status === 'checking' ? 'Checking for Updates…' :
        state.status === 'downloading' ? `Downloading Update (${state.percent.toFixed(0)}%)…` :
        'Check for Updates…';
      installItem.enabled = state.status === 'downloaded';
    }
  });
  const applicationMenu = Menu.buildFromTemplate([{
    label: app.name || 'Averidi Dashboard',
    submenu: [
      { role: 'about' },
      { type: 'separator' },
      checkItem,
      installItem,
      { type: 'separator' },
      { role: 'quit' }
    ]
  }]);
  Menu.setApplicationMenu(applicationMenu);
  updateManager.start();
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
    updateManager?.stop();
    updateManager = null;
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
      try { await initializeDesktopUpdates(); }
      catch (error) { console.error('DESKTOP_UPDATE_INITIALIZATION_FAILED', error?.message ?? error); }
      app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
      });
    } catch (error) {
      console.error('DESKTOP_STARTUP_FAILED', error?.message ?? error);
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
