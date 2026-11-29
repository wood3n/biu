import { app } from "electron";
import Store from "electron-store";
import { isDeepStrictEqual } from "node:util";

import { defaultAppSettings } from "@shared/settings/app-settings";
import { defaultDesktopLyricsSettings } from "@shared/settings/desktop-lyrics";
import { defaultShortcutSettings, mergeShortcutSettings } from "@shared/settings/shortcut-settings";
import { StoreNameMap } from "@shared/store";

import type { FullMediaDownloadTask } from "./ipc/download/types";

import { getUserDataPath } from "./utils";

export const appSettingsStore = new Store<{ appSettings: AppSettings }>({
  name: StoreNameMap.AppSettings,
  cwd: getUserDataPath(),
  defaults: {
    appSettings: {
      ...defaultAppSettings,
      downloadPath: app.getPath("downloads"),
    },
  },
});

export const userStore = new Store<UserInfo>({
  name: StoreNameMap.UserLoginInfo,
  cwd: getUserDataPath(),
  encryptionKey: StoreNameMap.UserLoginInfo,
});

export const mediaDownloadsStore = new Store<Record<string, FullMediaDownloadTask>>({
  name: StoreNameMap.MediaDownloads,
  cwd: getUserDataPath(),
});

export const shortcutKeyStore = new Store<ShortcutSettings>({
  name: StoreNameMap.ShortcutSettings,
  cwd: getUserDataPath(),
  defaults: {
    ...defaultShortcutSettings,
  },
});

// 老版本保存的快捷键配置缺少新增命令时，按 id 补齐默认项；无变化时不写盘
{
  const { enableGlobalShortcuts, shortcuts, globalShortcuts } = shortcutKeyStore.store;
  const merged = mergeShortcutSettings({ enableGlobalShortcuts, shortcuts, globalShortcuts });
  if (!isDeepStrictEqual(merged, { enableGlobalShortcuts, shortcuts, globalShortcuts })) {
    shortcutKeyStore.set(merged);
  }
}

export const lyricsCacheStore = new Store<Record<string, MusicLyrics>>({
  name: StoreNameMap.LyricsCache,
  cwd: getUserDataPath(),
  defaults: {},
});

export const desktopLyricsStore = new Store<DesktopLyricsSettings>({
  name: "desktop-lyrics",
  cwd: getUserDataPath(),
  defaults: {
    ...defaultDesktopLyricsSettings,
  },
});

/**
 * conf 每次 get 都会同步读文件并 JSON.parse（userStore 还要 pbkdf2 解密），
 * 热路径改读内存快照；任何写入（set/delete/clear）都会触发 change 事件使快照失效。
 * 返回的对象为共享快照，调用方不可修改。
 */
function createStoreSnapshot<T extends Record<string, any>>(store: Store<T>) {
  let snapshot: T | undefined;
  store.events.addEventListener("change", () => {
    snapshot = undefined;
  });
  return (): Readonly<T> => (snapshot ??= store.store);
}

export const getAppSettingsSnapshot = createStoreSnapshot(appSettingsStore);
export const getUserInfoSnapshot = createStoreSnapshot(userStore);
export const getDesktopLyricsSnapshot = createStoreSnapshot(desktopLyricsStore);
