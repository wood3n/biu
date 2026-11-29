import log from "electron-log";
import { createRequire } from "node:module";

type Handle = number | bigint;

interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface Win32Api {
  getForegroundWindow: () => Handle;
  getWindowRect: (hwnd: Handle, rect: Partial<Rect>) => boolean;
  monitorFromWindow: (hwnd: Handle, flags: number) => Handle;
  getMonitorInfo: (monitor: Handle, info: { cbSize: number; rcMonitor?: Rect }) => boolean;
  getClassName: (hwnd: Handle, buf: Uint16Array, size: number) => number;
  isZoomed: (hwnd: Handle) => boolean;
  getWindowLong: (hwnd: Handle, index: number) => number;
  monitorInfoSize: number;
}

const MONITOR_DEFAULTTONEAREST = 2;
const GWL_STYLE = -16;
const WS_CAPTION = 0x00c00000;
/** 桌面（壁纸）窗口，聚焦桌面时它会铺满屏幕 */
const DESKTOP_CLASSES = new Set(["Progman", "WorkerW"]);

let api: Win32Api | null | undefined;

/** 按需加载 koffi，仅 Windows 使用；加载失败时返回 null 且不再重试 */
function getApi(): Win32Api | null {
  if (api !== undefined) return api;
  api = null;
  if (process.platform !== "win32") return api;

  try {
    const koffi = createRequire(import.meta.url)("koffi") as typeof import("koffi");
    const user32 = koffi.load("user32.dll");
    const RECT = koffi.struct("BIU_RECT", { left: "long", top: "long", right: "long", bottom: "long" });
    const MONITORINFO = koffi.struct("BIU_MONITORINFO", {
      cbSize: "uint32",
      rcMonitor: RECT,
      rcWork: RECT,
      dwFlags: "uint32",
    });

    api = {
      getForegroundWindow: user32.func("intptr_t __stdcall GetForegroundWindow()"),
      getWindowRect: user32.func("bool __stdcall GetWindowRect(intptr_t, _Out_ BIU_RECT *)"),
      monitorFromWindow: user32.func("intptr_t __stdcall MonitorFromWindow(intptr_t, uint32_t)"),
      getMonitorInfo: user32.func("bool __stdcall GetMonitorInfoW(intptr_t, _Inout_ BIU_MONITORINFO *)"),
      getClassName: user32.func("int __stdcall GetClassNameW(intptr_t, _Out_ uint16_t *, int)"),
      isZoomed: user32.func("bool __stdcall IsZoomed(intptr_t)"),
      getWindowLong: user32.func("long __stdcall GetWindowLongW(intptr_t, int)"),
      monitorInfoSize: koffi.sizeof(MONITORINFO),
    };
  } catch (err) {
    log.warn("[fullscreen-detect] native api unavailable:", err);
  }
  return api;
}

function readHandle(buf: Buffer): Handle {
  return buf.length >= 8 ? buf.readBigInt64LE(0) : buf.readInt32LE(0);
}

/**
 * Windows：前台窗口是否在 target 所在显示器上全屏。
 * 判定：铺满整个显示器（含任务栏区域）、非桌面窗口，且「未最大化」或「无标题栏样式」。
 * 从最大化进入全屏（如浏览器 F11）时 IsZoomed 仍为 true，但 WS_CAPTION 会被去掉；
 * 自动隐藏任务栏时普通最大化窗口也铺满屏幕，靠 WS_CAPTION 排除。
 * 不用 SHQueryUserNotificationState：自动隐藏任务栏时最大化窗口也会被报告为全屏。
 */
export function isForegroundFullScreenOnSameMonitor(targetHwnd: Buffer) {
  const win = getApi();
  if (!win) return false;

  try {
    const fg = win.getForegroundWindow();
    if (!fg) return false;
    if (win.isZoomed(fg) && win.getWindowLong(fg, GWL_STYLE) & WS_CAPTION) return false;

    const monitor = win.monitorFromWindow(fg, MONITOR_DEFAULTTONEAREST);
    if (String(monitor) !== String(win.monitorFromWindow(readHandle(targetHwnd), MONITOR_DEFAULTTONEAREST))) {
      return false;
    }

    const rect: Partial<Rect> = {};
    const info: { cbSize: number; rcMonitor?: Rect } = { cbSize: win.monitorInfoSize };
    if (!win.getWindowRect(fg, rect) || !win.getMonitorInfo(monitor, info) || !info.rcMonitor) return false;

    const m = info.rcMonitor;
    const coversMonitor =
      rect.left! <= m.left && rect.top! <= m.top && rect.right! >= m.right && rect.bottom! >= m.bottom;
    if (!coversMonitor) return false;

    const buf = new Uint16Array(64);
    const len = win.getClassName(fg, buf, buf.length);
    return !DESKTOP_CLASSES.has(String.fromCharCode(...buf.subarray(0, len)));
  } catch (err) {
    log.warn("[fullscreen-detect] check failed:", err);
    return false;
  }
}
