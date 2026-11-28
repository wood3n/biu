import { useEffect } from "react";

import { startDesktopLyricsSync } from "@/common/utils/desktop-lyrics-sync";
import { useDesktopLyrics } from "@/store/desktop-lyrics";

/**
 * 主窗口侧：订阅桌面歌词开关状态，打开期间向歌词窗口同步歌词与进度。
 */
export function useDesktopLyricsBridge() {
  const visible = useDesktopLyrics(s => s.visible);

  useEffect(() => useDesktopLyrics.getState().init(), []);

  useEffect(() => {
    if (!visible) return;
    return startDesktopLyricsSync();
  }, [visible]);
}
