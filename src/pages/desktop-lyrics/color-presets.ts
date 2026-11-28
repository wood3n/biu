export interface DesktopLyricsColor {
  name: string;
  /** 已唱部分颜色 */
  played: string;
  /** 未唱部分颜色 */
  base: string;
}

const DESKTOP_LYRICS_COLOR_PRESETS: Record<DesktopLyricsColorPreset, DesktopLyricsColor> = {
  theme: { name: "主题色", played: "hsl(var(--heroui-primary))", base: "#ffffff" },
  sky: { name: "天蓝", played: "#38bdf8", base: "#ffffff" },
  pink: { name: "粉红", played: "#f472b6", base: "#ffffff" },
  green: { name: "青绿", played: "#4ade80", base: "#ffffff" },
  gold: { name: "金黄", played: "#facc15", base: "#ffffff" },
  white: { name: "纯白", played: "#ffffff", base: "rgba(255,255,255,0.55)" },
};

const ORDER = Object.keys(DESKTOP_LYRICS_COLOR_PRESETS) as DesktopLyricsColorPreset[];

export function getColorPreset(key: DesktopLyricsColorPreset) {
  return DESKTOP_LYRICS_COLOR_PRESETS[key] ?? DESKTOP_LYRICS_COLOR_PRESETS.theme;
}

export function nextColorPreset(key: DesktopLyricsColorPreset): DesktopLyricsColorPreset {
  const index = ORDER.indexOf(key);
  return ORDER[(index + 1) % ORDER.length];
}
