import { useEffect } from "react";

import { startDesktopLyricsSync } from "@/common/utils/desktop-lyrics-sync";
import { useDesktopLyrics } from "@/store/desktop-lyrics";
import { useModalStore } from "@/store/modal";

/**
 * 主窗口侧：订阅桌面歌词开关状态，打开期间向歌词窗口同步歌词与进度；
 * 响应桌面歌词的双击，打开全屏播放页。
 */
export function useDesktopLyricsBridge() {
  const visible = useDesktopLyrics(s => s.visible);

  useEffect(() => useDesktopLyrics.getState().init(), []);

  // 双击桌面歌词时，主进程已显示主窗口，这里打开全屏播放页
  useEffect(() => window.electron.onOpenFullScreenPlayer(() => useModalStore.getState().openFullScreenPlayer()), []);

  useEffect(() => {
    if (!visible) return;
    return startDesktopLyricsSync();
  }, [visible]);
}
