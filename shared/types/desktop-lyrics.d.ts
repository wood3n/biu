declare global {
  type DesktopLyricsColorPreset = "theme" | "sky" | "pink" | "green" | "gold" | "white";

  /** 桌面歌词持久化配置 */
  interface DesktopLyricsSettings {
    /** 是否显示（重启后恢复） */
    visible: boolean;
    /** 锁定后窗口点穿，不可拖动 */
    locked: boolean;
    fontSize: number;
    colorPreset: DesktopLyricsColorPreset;
    /** 有翻译时第二行显示翻译，否则显示下一句 */
    showTranslation: boolean;
    /** 其他应用或 Biu 窗口全屏时隐藏 */
    hideOnFullScreen: boolean;
    bounds?: { x: number; y: number; width: number; height: number };
  }

  /** 渲染端可修改的配置项 */
  type DesktopLyricsConfigPatch = Partial<
    Pick<DesktopLyricsSettings, "locked" | "fontSize" | "colorPreset" | "showTranslation" | "hideOnFullScreen">
  >;

  /** 渲染端可见的桌面歌词状态 */
  type DesktopLyricsState = Omit<DesktopLyricsSettings, "bounds">;
}

export {};
