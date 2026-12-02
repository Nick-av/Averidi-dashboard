'use strict';

const { app, BrowserWindow, protocol, session, net, dialog, safeStorage, Menu } = require('electron');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { open, readFile, lstat, realpath } = require('node:fs/promises');
const { desktopChannelFromVersion, normalizeDesktopChannel, desktopChannelProtocolScheme } = require('./update-feed.cjs');

const desktopChannel = app.isPackaged
  ? desktopChannelFromVersion(app.getVersion())
  : normalizeDesktopChannel(process.env.AVERIDI_DESKTOP_CHANNEL || 'development');
const desktopProtocolScheme = desktopChannelProtocolScheme(desktopChannel);
if (desktopChannel !== 'production') {
  app.setPath('userData', path.join(app.getPath('appData'), 'Averidi Dashboard ' + desktopChannel));
}

protocol.registerSchemesAsPrivileged([{
  scheme: desktopProtocolScheme,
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
  const backupBinaryDirectory = app.isPackaged
    ? path.join(process.resourcesPath, 'postgres-backup-tools', platformPostgresDirectory(), 'bin')
    : path.join(__dirname, '..', 'backup', 'tools', platformPostgresDirectory(), 'bin');
  return startDesktopApplication({
    userDataPath: app.getPath('userData'),
    runtimeResourceRoot,
    applicationRoot,
    nodeExecutable,
    binaryDirectory,
    backupBinaryDirectory,
    safeStorage,
    licensePublicKey: desktopLicensePublicKey(),
    releaseMode: process.env.DASHBOARD_RELEASE_MODE || 'GENERAL'
  });
}

async function backupDesktopData() {
  let keyFile;
  try {
    const selected = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose a location for the Averidi backup',
      properties: ['openDirectory', 'createDirectory']
    });
    if (selected.canceled || !selected.filePaths[0]) return;
    const root = path.resolve(selected.filePaths[0]);
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const keyChoice = await dialog.showSaveDialog(mainWindow, {
      title: 'Save the separate backup recovery key',
      defaultPath: path.join(app.getPath('documents'), 'Averidi-backup-recovery-key-' + timestamp + '.txt'),
      buttonLabel: 'Save Recovery Key'
    });
    if (keyChoice.canceled || !keyChoice.filePath) return;
    keyFile = path.resolve(keyChoice.filePath);
    const destination = path.join(root, 'Averidi-Backup-' + timestamp);
    const canonicalRoot = await realpath(root);
    const canonicalKeyFile = path.join(await realpath(path.dirname(keyFile)), path.basename(keyFile));
    const keyRelativePath = path.relative(canonicalRoot, canonicalKeyFile);
    if (!keyRelativePath || (keyRelativePath !== '..' && !keyRelativePath.startsWith('..' + path.sep) && !path.isAbsolute(keyRelativePath))) {
      throw new Error('Save the recovery key outside the selected backup location.');
    }
    const key = randomBytes(32);
    const handle = await open(keyFile, 'wx', 0o600);
    try { await handle.writeFile(key.toString('base64url') + '\n', 'utf8'); await handle.sync(); }
    finally { await handle.close(); }
    const result = await runtime.createBackup(destination, key);
    await dialog.showMessageBox(mainWindow, {
      type: 'info',
      title: 'Backup completed',
      message: 'Your Averidi Dashboard backup is complete.',
      detail: 'Database: ' + result.databaseBytes + ' bytes\nStorage files: ' + result.storageObjects +
        '\nStorage size: ' + result.storageBytes + ' bytes\n\nKeep the separate recovery-key file in a secure place. It is required to restore this backup on this or another computer.'
    });
  } catch (error) {
    dialog.showErrorBox('Backup failed', error?.message || 'Averidi could not complete the backup. Keep the separately saved recovery-key file only if a complete backup folder was created.');
  }
}

async function restoreDesktopData() {
  try {
    const backupChoice = await dialog.showOpenDialog(mainWindow, {
      title: 'Select an Averidi backup folder',
      properties: ['openDirectory']
    });
    if (backupChoice.canceled || !backupChoice.filePaths[0]) return;
    const keyChoice = await dialog.showOpenDialog(mainWindow, {
      title: 'Select the separate backup recovery-key file',
      properties: ['openFile']
    });
    if (keyChoice.canceled || !keyChoice.filePaths[0]) return;
    const keyInfo = await lstat(keyChoice.filePaths[0]);
    if (!keyInfo.isFile() || keyInfo.isSymbolicLink() || keyInfo.size > 128) throw new Error('The recovery-key file is invalid.');
    const keyText = (await readFile(keyChoice.filePaths[0], 'utf8')).trim();
    const key = Buffer.from(keyText, 'base64url');
    if (key.length !== 32 || key.toString('base64url') !== keyText) throw new Error('The recovery-key file is invalid.');
    const details = await runtime.inspectBackup(backupChoice.filePaths[0], key);
    const confirmation = await dialog.showMessageBox(mainWindow, {
      type: 'warning',
      buttons: ['Cancel', 'Restore Backup'],
      defaultId: 0,
      cancelId: 0,
      title: 'Restore Averidi Dashboard data',
      message: 'Restoring this backup will replace the current local Dashboard database and storage.',
      detail: 'Backup date: ' + details.createdAt + '\nDatabase: ' + details.databaseBytes + ' bytes\nStorage files: ' +
        details.storageObjects + '\n\nThe current database and storage are retained as rollback data. The application will restart after restoration.'
    });
    if (confirmation.response !== 1) return;
    const result = await runtime.restoreBackup(backupChoice.filePaths[0], key);
    mainWindow?.webContents.reload();
    await dialog.showMessageBox(mainWindow, {
      type: 'info',
      title: 'Restore completed',
      message: 'Averidi Dashboard data has been restored.',
      detail: 'The previous database (' + result.previousDatabase + ') and previous storage folder (' +
        result.previousStorage + ') have been retained. Do not delete them until you have verified the restored data.'
    });
  } catch (error) {
    dialog.showErrorBox('Restore failed', error?.message || 'Averidi could not restore the selected backup.');
  }
}

function installDesktopDataMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([{
    label: app.name || 'Averidi Dashboard',
    submenu: [
      { role: 'about' },
      { type: 'separator' },
      { label: 'Back Up Dashboard Data…', click: () => { void backupDesktopData(); } },
      { label: 'Restore Dashboard Data…', click: () => { void restoreDesktopData(); } },
      { type: 'separator' },
      { role: 'quit' }
    ]
  }]));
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
  const backupItem = { label: 'Back Up Dashboard Data…', click: () => { void backupDesktopData(); } };
  const restoreItem = { label: 'Restore Dashboard Data…', click: () => { void restoreDesktopData(); } };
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
      backupItem,
      restoreItem,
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
      if (url.protocol !== desktopProtocolScheme + ':' || url.hostname !== 'app') event.preventDefault();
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
      await protocol.handle(desktopProtocolScheme, createDesktopProtocolHandler({
        port: runtime.ports.webPort,
        scheme: desktopProtocolScheme,
        fetchImpl: (url, options) => net.fetch(url, options)
      }));
      session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
      session.defaultSession.setPermissionCheckHandler(() => false);
      createMainWindow();
      installDesktopDataMenu();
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
