import { readFileSync } from "node:fs";
import path from "node:path";
import updateFeed from "./update-feed.cjs";

const { validateUpdateFeedUrl } = updateFeed;

const INITIAL_STATE = Object.freeze({ status: "idle", version: null, percent: 0, message: "Updates have not been checked." });

function safeErrorMessage(error) {
  return typeof error?.message === "string" ? error.message.slice(0, 500) : "DESKTOP_UPDATE_FAILED";
}

export function hasSecureUpdateFeed(resourcesPath, readFile = filePath => readFileSync(filePath, "utf8")) {
  if (typeof resourcesPath !== "string" || !resourcesPath) return false;
  try {
    const content = readFile(path.join(resourcesPath, "app-update.yml"));
    if (!/^provider:\s*generic\s*$/m.test(content)) return false;
    const match = content.match(/^url:\s*["']?([^"'\r\n]+)["']?\s*$/m);
    if (!match) return false;
    validateUpdateFeedUrl(match[1].trim());
    return true;
  } catch { return false; }
}

export function createDesktopUpdateManager({
  app,
  autoUpdater,
  dialog,
  feedConfigured,
  onStateChange = () => {},
  logger = console,
  setTimeoutImpl = setTimeout,
  clearTimeoutImpl = clearTimeout,
  setIntervalImpl = setInterval,
  clearIntervalImpl = clearInterval,
  startupDelayMs = 30_000,
  checkIntervalMs = 6 * 60 * 60 * 1000
}) {
  let state = { ...INITIAL_STATE };
  let started = false;
  let stopped = false;
  let inFlight = null;
  let startupTimer = null;
  let intervalTimer = null;
  let interactiveCheck = false;
  let promptInProgress = false;
  let lastReportedError = null;

  function publish(next) {
    state = { ...state, ...next };
    try { onStateChange({ ...state }); } catch (error) { logger.error?.("DESKTOP_UPDATE_STATE_LISTENER_FAILED", error); }
    return { ...state };
  }

  async function showMessage(options) {
    if (!dialog?.showMessageBox) return { response: options.cancelId ?? 0 };
    return dialog.showMessageBox(options);
  }

  async function offerDownload(info) {
    if (promptInProgress || stopped) return;
    promptInProgress = true;
    const version = typeof info?.version === "string" ? info.version : "a new version";
    publish({ status: "available", version, percent: 0, message: `Version ${version} is available.` });
    try {
      const result = await showMessage({
        type: "info",
        title: "Averidi Dashboard update available",
        message: `Version ${version} is available.`,
        detail: "Download the verified update now? You can continue working while it downloads.",
        buttons: ["Download update", "Later"],
        defaultId: 0,
        cancelId: 1,
        noLink: true
      });
      if (result.response !== 0 || stopped) {
        publish({ status: "available", message: `Version ${version} is available when you are ready.` });
        return;
      }
      publish({ status: "downloading", message: `Downloading version ${version}…`, percent: 0 });
      await autoUpdater.downloadUpdate();
    } catch (error) {
      logger.error?.("DESKTOP_UPDATE_DOWNLOAD_FAILED", error);
      publish({ status: "error", message: "The update could not be downloaded. Your installed version has not been changed.", error: safeErrorMessage(error) });
      await showMessage({
        type: "warning",
        title: "Update download failed",
        message: "The update could not be downloaded or verified.",
        detail: "Your current installation and local data have not been changed. Check your internet connection and try again.",
        buttons: ["OK"],
        defaultId: 0,
        noLink: true
      });
    } finally {
      promptInProgress = false;
    }
  }

  async function offerInstall(info) {
    const version = typeof info?.version === "string" ? info.version : state.version ?? "the new version";
    publish({ status: "downloaded", version, percent: 100, message: `Version ${version} is downloaded and verified.` });
    const result = await showMessage({
      type: "info",
      title: "Update ready to install",
      message: `Averidi Dashboard ${version} is ready.`,
      detail: "Restart Averidi Dashboard to install the update. Your local database and files are kept in place.",
      buttons: ["Restart and install", "Later"],
      defaultId: 0,
      cancelId: 1,
      noLink: true
    });
    if (result.response === 0) installDownloadedUpdate();
  }

  function onError(error) {
    if (lastReportedError === error) return;
    lastReportedError = error;
    logger.error?.("DESKTOP_UPDATE_ERROR", error);
    publish({ status: "error", message: "Update check or verification failed. The current installation was left unchanged.", error: safeErrorMessage(error) });
    if (interactiveCheck && !stopped) {
      void showMessage({
        type: "warning",
        title: "Update check failed",
        message: "Averidi Dashboard could not verify the update.",
        detail: "Check your internet connection and try again. No update was installed.",
        buttons: ["OK"],
        defaultId: 0,
        noLink: true
      });
    }
  }

  async function checkForUpdates({ interactive = false } = {}) {
    if (!app?.isPackaged) return { status: "disabled" };
    if (stopped) return { status: "stopped" };
    if (!feedConfigured) {
      const result = publish({ status: "unconfigured", message: "This build has no secure update feed configured." });
      if (interactive) await showMessage({
        type: "warning",
        title: "Updates are not configured",
        message: "This installation does not have a verified update feed.",
        detail: "Install an official Averidi Dashboard release to receive desktop updates.",
        buttons: ["OK"],
        defaultId: 0,
        noLink: true
      });
      return result;
    }
    if (["downloading", "downloaded", "installing"].includes(state.status)) return { ...state };
    if (inFlight) return inFlight;
    interactiveCheck = interactive;
    publish({ status: "checking", message: "Checking for updates…" });
    inFlight = (async () => {
      try {
        const result = await autoUpdater.checkForUpdates();
        if (result?.isUpdateAvailable === false && !stopped) {
          publish({ status: "current", version: result?.updateInfo?.version ?? app.getVersion?.() ?? null, message: "Averidi Dashboard is up to date." });
          if (interactive) await showMessage({
            type: "info",
            title: "No updates available",
            message: "You are using the latest available version of Averidi Dashboard.",
            buttons: ["OK"],
            defaultId: 0,
            noLink: true
          });
        }
        return result;
      } catch (error) {
        onError(error);
        return { status: "error", error };
      } finally {
        inFlight = null;
        interactiveCheck = false;
      }
    })();
    return inFlight;
  }

  async function installDownloadedUpdate() {
    if (state.status !== "downloaded" || stopped) return false;
    publish({ status: "installing", message: "Restarting to install the verified update…" });
    autoUpdater.quitAndInstall(false, true);
    return true;
  }

  function onChecking() {
    publish({ status: "checking", message: "Checking for updates…" });
  }
  function onAvailable(info) {
    void offerDownload(info);
  }
  function onNotAvailable(info) {
    publish({ status: "current", version: info?.version ?? app.getVersion?.() ?? null, message: "Averidi Dashboard is up to date." });
  }
  function onProgress(progress) {
    const percent = Number.isFinite(progress?.percent) ? Math.max(0, Math.min(100, progress.percent)) : 0;
    publish({ status: "downloading", percent, message: `Downloading update: ${percent.toFixed(0)}%` });
  }
  function onDownloaded(info) {
    void offerInstall(info).catch(onError);
  }
  function onCancelled() {
    publish({ status: "available", message: "The update download was cancelled." });
  }

  function start() {
    if (started || stopped || !app?.isPackaged || !feedConfigured) return false;
    started = true;
    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = false;
    autoUpdater.allowDowngrade = false;
    // Prerelease versions are built only for isolated development/preview feeds.
    autoUpdater.allowPrerelease = /^\d+\.\d+\.\d+-/.test(app.getVersion?.() || "");
    autoUpdater.forceDevUpdateConfig = false;
    autoUpdater.on("checking-for-update", onChecking);
    autoUpdater.on("update-available", onAvailable);
    autoUpdater.on("update-not-available", onNotAvailable);
    autoUpdater.on("download-progress", onProgress);
    autoUpdater.on("update-downloaded", onDownloaded);
    autoUpdater.on("update-cancelled", onCancelled);
    autoUpdater.on("error", onError);
    startupTimer = setTimeoutImpl(() => { void checkForUpdates(); }, startupDelayMs);
    intervalTimer = setIntervalImpl(() => { void checkForUpdates(); }, checkIntervalMs);
    startupTimer?.unref?.();
    intervalTimer?.unref?.();
    return true;
  }

  function stop() {
    if (stopped) return;
    stopped = true;
    if (startupTimer) clearTimeoutImpl(startupTimer);
    if (intervalTimer) clearIntervalImpl(intervalTimer);
    startupTimer = null;
    intervalTimer = null;
    autoUpdater.removeListener?.("checking-for-update", onChecking);
    autoUpdater.removeListener?.("update-available", onAvailable);
    autoUpdater.removeListener?.("update-not-available", onNotAvailable);
    autoUpdater.removeListener?.("download-progress", onProgress);
    autoUpdater.removeListener?.("update-downloaded", onDownloaded);
    autoUpdater.removeListener?.("update-cancelled", onCancelled);
    autoUpdater.removeListener?.("error", onError);
  }

  return Object.freeze({
    start,
    stop,
    checkForUpdates,
    installDownloadedUpdate,
    getState: () => ({ ...state })
  });
}
