import { app, BrowserWindow } from "electron";
import isDev from "electron-is-dev";
import log from "electron-log";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { applyProxySettings } from "./ipc/app";
import { channel } from "./ipc/channel";
import { quitAndSaveTasks } from "./ipc/download";
import { registerIpcHandlers } from "./ipc/index";
import { flushLyricsCache } from "./lyrics-cache";
import { destroyMiniPlayer } from "./mini-player";
import { injectAuthCookie } from "./network/cookie";
import { installWebRequestInterceptors } from "./network/interceptor";
import { registerAllShortcuts, unregisterAllShortcuts } from "./shortcut";
import { getAppSettingsSnapshot } from "./store";
import { autoUpdater, setupAutoUpdater, stopCheckForUpdates } from "./updater";
import { getWindowIcon } from "./utils";
import {
  destroyDesktopLyricsWindow,
  initDesktopLyrics,
  onDesktopLyricsStateChange,
  restoreDesktopLyrics,
} from "./windows/desktop-lyrics";
import { setupWindowsThumbar } from "./windows/thumbar";
import { createTray, destroyTray, refreshTrayMenu } from "./windows/tray"; // 托盘功能

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

log.initialize();

if (isDev) {
  // 为 chrome-devtools-mcp 开启远程调试端口
  app.commandLine.appendSwitch("remote-debugging-port", "");
  // 开发环境数据隔离
  app.setPath("userData", path.join(app.getPath("appData"), `biu-dev`));
}

let mainWindow: BrowserWindow | null = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    title: isDev ? "Biu-dev" : "Biu",
    icon: getWindowIcon(),
    show: true,
    hasShadow: true,
    width: 1200,
    height: 800,
    minWidth: 1200,
    minHeight: 800,
    resizable: true,
    // 跟随 web 页面大小
    useContentSize: true,
    // 窗口居中
    center: true,
    // 无边框
    frame: false,
    transparent: false,
    titleBarStyle: "hidden",
    titleBarOverlay: false,
    trafficLightPosition: { x: 8, y: 8 },
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      webSecurity: true,
      contextIsolation: true,
      nodeIntegration: false,
      devTools: isDev,
    },
  });

  // 禁止通过中键/target=_blank/window.open 等方式在 Electron 中打开新窗口
  // 不影响当前窗口内的左键导航与其他鼠标按键行为
  mainWindow.webContents.setWindowOpenHandler(() => {
    return { action: "deny" };
  });

  // 禁止 Ctrl+R / Cmd+R 刷新页面
  mainWindow.webContents.on("before-input-event", (event, input) => {
    if ((input.control || input.meta) && input.key.toLowerCase() === "r") {
      event.preventDefault();
    }
  });

  const indexPath = path.resolve(__dirname, "../dist/web/index.html");
  mainWindow.loadFile(indexPath);

  // 初始化 Windows 任务栏缩略按钮，并监听播放状态更新
  if (process.platform === "win32") {
    setupWindowsThumbar(mainWindow);

    // 拦截 WM_INITMENU (0x0116) 消息，阻止系统菜单
    mainWindow.hookWindowMessage(0x0116, () => {
      mainWindow?.setEnabled(false);
      setTimeout(() => {
        mainWindow?.setEnabled(true);
      }, 100);
      return true;
    });
  }

  mainWindow.on("maximize", () => {
    mainWindow?.webContents.send(channel.window.maximize);
  });

  mainWindow.on("unmaximize", () => {
    mainWindow?.webContents.send(channel.window.unmaximize);
  });

  mainWindow.on("enter-full-screen", () => {
    mainWindow?.webContents.send(channel.window.enterFullScreen);
  });

  mainWindow.on("leave-full-screen", () => {
    mainWindow?.webContents.send(channel.window.leaveFullScreen);
  });

  // 从store获取配置，判断是否关闭窗口时隐藏还是退出程序
  mainWindow.on("close", event => {
    const closeWindowOption = getAppSettingsSnapshot().appSettings.closeWindowOption;

    if ((app as any).quitting) {
      return;
    }

    if (closeWindowOption === "hide") {
      event.preventDefault();
      mainWindow?.hide();
    } else if (closeWindowOption === "exit") {
      if ((app as any).quitting) {
        mainWindow = null;
      }
    }
  });

  // 主窗口真正关闭时一并关闭桌面歌词，否则其存在会阻止 window-all-closed 退出应用
  mainWindow.on("closed", () => {
    destroyDesktopLyricsWindow();
  });
}

const gotTheLock = app.requestSingleInstanceLock();

if (!gotTheLock) {
  app.quit();
} else {
  app.whenReady().then(() => {
    try {
      const settings = getAppSettingsSnapshot().appSettings;
      applyProxySettings(settings?.proxySettings).catch(error => {
        log.error("[main] Failed to apply proxy settings on startup:", error);
      });
    } catch (error) {
      log.error("[main] Failed to read proxy settings from store:", error);
    }

    initDesktopLyrics({ getMainWindow: () => mainWindow });
    createWindow();
    injectAuthCookie();

    installWebRequestInterceptors();

    registerIpcHandlers({
      getMainWindow: () => mainWindow,
    });

    setupAutoUpdater({
      getMainWindow: () => mainWindow,
    });

    registerAllShortcuts(() => mainWindow);

    if (process.platform !== "darwin") {
      createTray({
        getMainWindow: () => mainWindow,
        onExit: () => {
          (app as any).quitting = true;
          app.quit();
        },
      });
      onDesktopLyricsStateChange(() => refreshTrayMenu());
    }

    restoreDesktopLyrics();
  });

  app.on("activate", () => mainWindow?.show());

  app.on("before-quit", () => {
    (app as any).quitting = true;
  });

  app.on("will-quit", () => {
    try {
      quitAndSaveTasks();
    } catch (err) {
      log.error("[main] quitAndSaveTasks failed:", err);
    }

    try {
      flushLyricsCache();
    } catch (err) {
      log.error("[main] flushLyricsCache failed:", err);
    }

    try {
      destroyTray();
    } catch (err) {
      log.warn("[main] destroyTray failed:", err);
    }

    destroyMiniPlayer();
    destroyDesktopLyricsWindow();

    stopCheckForUpdates();
    autoUpdater.removeAllListeners();

    unregisterAllShortcuts();

    if (isDev) {
      process.exit(0);
    }
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") {
      app.quit();
    }
  });

  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) {
        mainWindow.restore();
      }

      if (!mainWindow.isVisible()) {
        mainWindow.show();
      }

      mainWindow.focus();
    } else {
      createWindow();
    }
  });
}

// 全局异常处理，避免未捕获异常导致进程异常驻留
process.on("uncaughtException", err => {
  log.error("[uncaughtException]", err);
  (app as any).quitting = true;
  app.quit();
});

process.on("unhandledRejection", reason => {
  log.error("[unhandledRejection]", reason);
});
