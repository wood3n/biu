import { ipcMain } from "electron";

import { channel } from "./channel";

/** 系统字体列表枚举较慢，成功后缓存结果；失败不缓存以便下次重试 */
let fontsPromise: Promise<IFontInfo[]> | null = null;

function getFonts() {
  if (!fontsPromise) {
    fontsPromise = import("font-list")
      .then(({ getFonts2 }) => getFonts2())
      .catch(err => {
        fontsPromise = null;
        throw err;
      });
  }
  return fontsPromise;
}

export function registerFontHandlers() {
  ipcMain.handle(channel.font.getFonts, async () => {
    return getFonts();
  });
}
