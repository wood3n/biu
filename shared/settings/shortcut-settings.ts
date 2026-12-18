export const defaultShortcutSettings: ShortcutSettings = {
  enableGlobalShortcuts: true,
  shortcuts: [
    {
      id: "togglePlay",
      name: "播放/暂停",
      shortcut: "CommandOrControl+P",
    },
    {
      id: "prev",
      name: "上一首",
      shortcut: "CommandOrControl+Left",
    },
    {
      id: "next",
      name: "下一首",
      shortcut: "CommandOrControl+Right",
    },
    {
      id: "volumeUp",
      name: "音量加",
      shortcut: "CommandOrControl+Up",
    },
    {
      id: "volumeDown",
      name: "音量减",
      shortcut: "CommandOrControl+Down",
    },
    {
      id: "toggleMiniMode",
      name: "切换mini/完整模式",
      shortcut: "CommandOrControl+M",
    },
    {
      id: "toggleDesktopLyrics",
      name: "打开/关闭桌面歌词",
      shortcut: "CommandOrControl+Shift+L",
    },
  ],
  globalShortcuts: [
    {
      id: "togglePlay",
      name: "播放/暂停",
      shortcut: "CommandOrControl+Alt+P",
    },
    {
      id: "prev",
      name: "上一首",
      shortcut: "CommandOrControl+Alt+Left",
    },
    {
      id: "next",
      name: "下一首",
      shortcut: "CommandOrControl+Alt+Right",
    },
    {
      id: "volumeUp",
      name: "音量加",
      shortcut: "CommandOrControl+Alt+Up",
    },
    {
      id: "volumeDown",
      name: "音量减",
      shortcut: "CommandOrControl+Alt+Down",
    },
    {
      id: "toggleMiniMode",
      name: "切换mini/完整模式",
      shortcut: "CommandOrControl+Alt+M",
    },
    {
      id: "toggleDesktopLyrics",
      name: "打开/关闭桌面歌词",
      shortcut: "CommandOrControl+Alt+L",
    },
  ],
};

const appendMissing = (stored: ShortcutItem[] | undefined, defaults: ShortcutItem[]) => {
  if (!Array.isArray(stored)) return defaults;
  const ids = new Set(stored.map(item => item.id));
  return [...stored, ...defaults.filter(item => !ids.has(item.id))];
};

/**
 * 合并已保存的快捷键配置与默认配置：保留用户已有设置，补齐新增命令的默认项。
 */
export function mergeShortcutSettings(stored?: Partial<ShortcutSettings>): ShortcutSettings {
  return {
    enableGlobalShortcuts: stored?.enableGlobalShortcuts ?? defaultShortcutSettings.enableGlobalShortcuts,
    shortcuts: appendMissing(stored?.shortcuts, defaultShortcutSettings.shortcuts),
    globalShortcuts: appendMissing(stored?.globalShortcuts, defaultShortcutSettings.globalShortcuts),
  };
}
