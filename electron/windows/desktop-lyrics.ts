import { app, BrowserWindow, screen } from "electron";
import isDev from "electron-is-dev";
import log from "electron-log";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  DESKTOP_LYRICS_MAX_FONT_SIZE,
  DESKTOP_LYRICS_MIN_FONT_SIZE,
  DESKTOP_LYRICS_MIN_WIDTH,
  getDesktopLyricsWindowHeight,
} from "@shared/settings/desktop-lyrics";

import { channel } from "../ipc/channel";
import { destroyMiniPlayer } from "../mini-player";
import { desktopLyricsStore, getDesktopLyricsSnapshot } from "../store";
import { isForegroundFullScreenOnSameMonitor } from "./fullscreen-detect";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DEFAULT_WIDTH = 900;
/** 默认位置距屏幕工作区底部的距离 */
const DEFAULT_BOTTOM_GAP = 80;
/** 全屏检测轮询间隔 */
const FULLSCREEN_POLL_INTERVAL = 1000;

let lyricsWindow: BrowserWindow | null = null;
let getMainWindow: () => BrowserWindow | null = () => null;
let saveBoundsTimer: NodeJS.Timeout | null = null;
const stateListeners = new Set<(state: DesktopLyricsState) => void>();
/** 因全屏而临时隐藏 */
let suppressed = false;
let fullScreenPollTimer: NodeJS.Timeout | null = null;

const isAlive = (win: BrowserWindow | null): win is BrowserWindow => Boolean(win && !win.isDestroyed());

export function getDesktopLyricsState(): DesktopLyricsState {
  const { visible, locked, fontSize, colorPreset, showTranslation, hideOnFullScreen } = getDesktopLyricsSnapshot();
  return { visible, locked, fontSize, colorPreset, showTranslation, hideOnFullScreen };
}

/** 订阅状态变化（如托盘菜单刷新），返回取消订阅函数 */
export function onDesktopLyricsStateChange(listener: (state: DesktopLyricsState) => void) {
  stateListeners.add(listener);
  return () => stateListeners.delete(listener);
}

function broadcastState() {
  const state = getDesktopLyricsState();
  for (const win of [getMainWindow(), lyricsWindow]) {
    if (isAlive(win)) {
      win.webContents.send(channel.desktopLyrics.stateChanged, state);
    }
  }
  stateListeners.forEach(listener => {
    try {
      listener(state);
    } catch (err) {
      log.error("[desktop-lyrics] state listener failed:", err);
    }
  });
}

/** 计算初始位置：优先使用保存的位置（需仍在某个显示器内），否则主屏底部居中 */
function resolveBounds(fontSize: number) {
  const height = getDesktopLyricsWindowHeight(fontSize);
  const saved = getDesktopLyricsSnapshot().bounds;

  if (saved) {
    const display = screen.getDisplayMatching({ ...saved, height });
    const area = display.workArea;
    const intersects =
      saved.x < area.x + area.width &&
      saved.x + saved.width > area.x &&
      saved.y < area.y + area.height &&
      saved.y + height > area.y;
    if (intersects) {
      return { x: saved.x, y: saved.y, width: Math.max(DESKTOP_LYRICS_MIN_WIDTH, saved.width), height };
    }
  }

  const area = screen.getPrimaryDisplay().workArea;
  const width = Math.min(DEFAULT_WIDTH, area.width);
  return {
    x: Math.round(area.x + (area.width - width) / 2),
    y: Math.round(area.y + area.height - height - DEFAULT_BOTTOM_GAP),
    width,
    height,
  };
}

function scheduleSaveBounds() {
  if (saveBoundsTimer) clearTimeout(saveBoundsTimer);
  saveBoundsTimer = setTimeout(() => {
    saveBoundsTimer = null;
    if (isAlive(lyricsWindow)) {
      desktopLyricsStore.set("bounds", lyricsWindow.getBounds());
    }
  }, 300);
}

function applyLocked(locked: boolean) {
  if (!isAlive(lyricsWindow)) return;
  // 锁定时点穿；forward 让渲染端仍能收到 mousemove，用于悬停显示解锁按钮（Linux 不支持 forward）
  lyricsWindow.setIgnoreMouseEvents(locked, locked ? { forward: true } : undefined);
}

/** 当前是否有全屏内容：Biu 窗口全屏 / 其他应用全屏（仅 Windows） */
function isFullScreenActive() {
  const main = getMainWindow();
  if (isAlive(main) && main.isFocused() && main.isFullScreen()) return true;
  return (
    process.platform === "win32" &&
    isAlive(lyricsWindow) &&
    isForegroundFullScreenOnSameMonitor(lyricsWindow.getNativeWindowHandle())
  );
}

/** 按全屏状态隐藏/恢复歌词窗口，不改变保存的显示状态 */
function refreshFullScreenSuppression() {
  if (!isAlive(lyricsWindow)) return;
  const next = getDesktopLyricsSnapshot().hideOnFullScreen && isFullScreenActive();
  if (next === suppressed) return;
  suppressed = next;
  if (next) {
    lyricsWindow.hide();
  } else {
    lyricsWindow.showInactive();
  }
}

function onAnyWindowFocusChange() {
  refreshFullScreenSuppression();
}

/** 歌词窗口存在且开启「全屏时隐藏」时轮询；焦点变化即时刷新 */
function syncFullScreenWatcher() {
  const shouldWatch = isAlive(lyricsWindow) && getDesktopLyricsSnapshot().hideOnFullScreen;
  if (shouldWatch && !fullScreenPollTimer) {
    fullScreenPollTimer = setInterval(refreshFullScreenSuppression, FULLSCREEN_POLL_INTERVAL);
    app.on("browser-window-focus", onAnyWindowFocusChange);
    app.on("browser-window-blur", onAnyWindowFocusChange);
  } else if (!shouldWatch && fullScreenPollTimer) {
    clearInterval(fullScreenPollTimer);
    fullScreenPollTimer = null;
    app.off("browser-window-focus", onAnyWindowFocusChange);
    app.off("browser-window-blur", onAnyWindowFocusChange);
  }
  refreshFullScreenSuppression();
}

/** macOS 全屏应用位于独立空间，是否在其上显示由该选项控制 */
function applyMacFullScreenVisibility() {
  if (process.platform !== "darwin" || !isAlive(lyricsWindow)) return;
  lyricsWindow.setVisibleOnAllWorkspaces(true, {
    visibleOnFullScreen: !getDesktopLyricsSnapshot().hideOnFullScreen,
  });
}

function createWindow() {
  const { fontSize, locked } = getDesktopLyricsSnapshot();
  const bounds = resolveBounds(fontSize);

  lyricsWindow = new BrowserWindow({
    ...bounds,
    title: "Biu Desktop Lyrics",
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: "#00000000",
    hasShadow: false,
    // 透明窗口在部分平台上原生缩放不可靠，宽度由渲染端拖动边缘调整
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    titleBarOverlay: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      webSecurity: true,
      contextIsolation: true,
      nodeIntegration: false,
      devTools: isDev,
    },
  });

  // 置于全屏应用之上；开启「全屏时隐藏」时由全屏检测临时隐藏
  lyricsWindow.setAlwaysOnTop(true, "screen-saver");
  applyMacFullScreenVisibility();

  lyricsWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));

  lyricsWindow.webContents.on("before-input-event", (event, input) => {
    if ((input.control || input.meta) && input.key.toLowerCase() === "r") {
      event.preventDefault();
    }
  });

  lyricsWindow.webContents.on("context-menu", e => e.preventDefault());

  if (process.platform === "win32") {
    // 拦截 WM_INITMENU (0x0116) 消息，阻止系统菜单
    lyricsWindow.hookWindowMessage(0x0116, () => {
      lyricsWindow?.setEnabled(false);
      setTimeout(() => lyricsWindow?.setEnabled(true), 100);
      return true;
    });
  }

  lyricsWindow.once("ready-to-show", () => {
    // 不抢占当前应用焦点；全屏期间先不显示，退出全屏时由检测恢复
    if (!suppressed) lyricsWindow?.showInactive();
  });

  lyricsWindow.on("move", scheduleSaveBounds);
  lyricsWindow.on("resize", scheduleSaveBounds);

  lyricsWindow.on("closed", () => {
    lyricsWindow = null;
    suppressed = false;
    syncFullScreenWatcher();
  });

  applyLocked(locked);
  syncFullScreenWatcher();

  const indexPath = path.resolve(__dirname, "../dist/web/index.html");
  lyricsWindow.loadFile(indexPath, { hash: "desktop-lyrics" });
}

export function initDesktopLyrics(options: { getMainWindow: () => BrowserWindow | null }) {
  getMainWindow = options.getMainWindow;
}

/** 启动时按上次状态恢复 */
export function restoreDesktopLyrics() {
  if (getDesktopLyricsSnapshot().visible && !isAlive(lyricsWindow)) {
    createWindow();
  }
}

function showDesktopLyrics() {
  desktopLyricsStore.set("visible", true);
  if (!isAlive(lyricsWindow)) {
    createWindow();
  } else if (!suppressed) {
    lyricsWindow.showInactive();
  }
  broadcastState();
}

function hideDesktopLyrics() {
  desktopLyricsStore.set("visible", false);
  destroyDesktopLyricsWindow();
  broadcastState();
}

export function toggleDesktopLyrics() {
  if (getDesktopLyricsSnapshot().visible && isAlive(lyricsWindow)) {
    hideDesktopLyrics();
  } else {
    showDesktopLyrics();
  }
  return getDesktopLyricsState();
}

export function updateDesktopLyricsConfig(patch: DesktopLyricsConfigPatch) {
  if (typeof patch.locked === "boolean") {
    desktopLyricsStore.set("locked", patch.locked);
    applyLocked(patch.locked);
  }

  if (typeof patch.fontSize === "number" && Number.isFinite(patch.fontSize)) {
    const fontSize = Math.round(
      Math.min(DESKTOP_LYRICS_MAX_FONT_SIZE, Math.max(DESKTOP_LYRICS_MIN_FONT_SIZE, patch.fontSize)),
    );
    desktopLyricsStore.set("fontSize", fontSize);
    if (isAlive(lyricsWindow)) {
      const { x, y, width } = lyricsWindow.getBounds();
      lyricsWindow.setBounds({ x, y, width, height: getDesktopLyricsWindowHeight(fontSize) });
    }
  }

  if (typeof patch.colorPreset === "string") {
    desktopLyricsStore.set("colorPreset", patch.colorPreset);
  }

  if (typeof patch.showTranslation === "boolean") {
    desktopLyricsStore.set("showTranslation", patch.showTranslation);
  }

  if (typeof patch.hideOnFullScreen === "boolean") {
    desktopLyricsStore.set("hideOnFullScreen", patch.hideOnFullScreen);
    applyMacFullScreenVisibility();
    syncFullScreenWatcher();
  }

  broadcastState();
  return getDesktopLyricsState();
}

/** 显示并聚焦主窗口，不可用时返回 null */
function showMainWindow() {
  const win = getMainWindow();
  if (!isAlive(win)) return null;
  // 与托盘点击一致：迷你模式下先退出迷你窗口
  destroyMiniPlayer();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  return win;
}

/** 显示主窗口并跳转到桌面歌词设置 */
export function openDesktopLyricsSettings() {
  showMainWindow()?.webContents.send(channel.router.navigate, "/settings?tab=desktop-lyrics");
}

/** 显示主窗口并打开全屏播放页 */
export function openFullScreenPlayerFromDesktopLyrics() {
  showMainWindow()?.webContents.send(channel.desktopLyrics.openPlayer);
}

/** 锁定状态下，渲染端悬停在解锁按钮上时临时恢复鼠标事件 */
export function setDesktopLyricsIgnoreMouse(ignore: boolean) {
  if (!isAlive(lyricsWindow)) return;
  if (!getDesktopLyricsSnapshot().locked) return;
  lyricsWindow.setIgnoreMouseEvents(ignore, ignore ? { forward: true } : undefined);
}

/** 渲染端拖动/调整宽度；高度始终由字号决定 */
export function setDesktopLyricsBounds(next: { x?: number; y?: number; width?: number }) {
  if (!isAlive(lyricsWindow)) return;
  if (getDesktopLyricsSnapshot().locked) return;
  const current = lyricsWindow.getBounds();
  const toInt = (value: number | undefined, fallback: number) =>
    typeof value === "number" && Number.isFinite(value) ? Math.round(value) : fallback;

  lyricsWindow.setBounds({
    x: toInt(next.x, current.x),
    y: toInt(next.y, current.y),
    width: Math.max(DESKTOP_LYRICS_MIN_WIDTH, toInt(next.width, current.width)),
    height: current.height,
  });
}

/** 销毁窗口但不改变保存的显示状态（用于退出应用） */
export function destroyDesktopLyricsWindow() {
  if (saveBoundsTimer) {
    clearTimeout(saveBoundsTimer);
    saveBoundsTimer = null;
  }
  if (isAlive(lyricsWindow)) {
    desktopLyricsStore.set("bounds", lyricsWindow.getBounds());
    lyricsWindow.destroy();
  }
  lyricsWindow = null;
  suppressed = false;
  syncFullScreenWatcher();
}
