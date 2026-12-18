import { ipcMain } from "electron";

import {
  getDesktopLyricsState,
  openDesktopLyricsSettings,
  openFullScreenPlayerFromDesktopLyrics,
  setDesktopLyricsBounds,
  setDesktopLyricsIgnoreMouse,
  toggleDesktopLyrics,
  updateDesktopLyricsConfig,
} from "../windows/desktop-lyrics";
import { channel } from "./channel";

export function registerDesktopLyricsHandlers() {
  ipcMain.handle(channel.desktopLyrics.getState, () => getDesktopLyricsState());

  ipcMain.handle(channel.desktopLyrics.toggle, () => toggleDesktopLyrics());

  ipcMain.handle(channel.desktopLyrics.updateConfig, (_, patch: DesktopLyricsConfigPatch) =>
    updateDesktopLyricsConfig(patch ?? {}),
  );

  ipcMain.on(channel.desktopLyrics.setIgnoreMouse, (_, ignore: boolean) => {
    setDesktopLyricsIgnoreMouse(Boolean(ignore));
  });

  ipcMain.on(channel.desktopLyrics.openSettings, () => {
    openDesktopLyricsSettings();
  });

  ipcMain.on(channel.desktopLyrics.openPlayer, () => {
    openFullScreenPlayerFromDesktopLyrics();
  });

  ipcMain.on(channel.desktopLyrics.setBounds, (_, bounds: { x?: number; y?: number; width?: number }) => {
    setDesktopLyricsBounds(bounds ?? {});
  });
}
