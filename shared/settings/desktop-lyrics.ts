export const DESKTOP_LYRICS_MIN_FONT_SIZE = 20;
export const DESKTOP_LYRICS_MAX_FONT_SIZE = 72;
export const DESKTOP_LYRICS_MIN_WIDTH = 360;

export const defaultDesktopLyricsSettings: DesktopLyricsSettings = {
  visible: false,
  locked: false,
  fontSize: 34,
  colorPreset: "theme",
  showTranslation: true,
  hideOnFullScreen: true,
};

/** 工具栏高度 + 上下留白（像素），与渲染端布局保持一致 */
const CHROME_HEIGHT = 36 + 24;

/**
 * 根据字号计算窗口高度：工具栏 + 主句（1.4 行高）+ 副句（0.7 倍字号，1.4 行高）。
 */
export function getDesktopLyricsWindowHeight(fontSize: number) {
  return Math.round(CHROME_HEIGHT + fontSize * 1.4 + fontSize * 0.7 * 1.4 + 8);
}
