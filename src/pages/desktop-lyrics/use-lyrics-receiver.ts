import { useCallback, useEffect, useRef, useState } from "react";

import { PlayMode } from "@/common/constants/audio";
import {
  createDesktopLyricsChannel,
  type DesktopLyricsCommand,
  type DesktopLyricsContent,
  type DesktopLyricsMessageFromLyrics,
  type DesktopLyricsMessageFromMain,
  type DesktopLyricsProgress,
} from "@/common/utils/desktop-lyrics-sync";

/** 两次进度消息之间最多外推的时长（秒），避免主窗口卡顿时歌词跑飞 */
const MAX_EXTRAPOLATE_SECONDS = 1.5;

/**
 * 歌词窗口侧：接收主窗口同步的歌词与进度，并提供平滑的当前播放时间估算。
 */
export function useLyricsReceiver() {
  const channelRef = useRef<BroadcastChannel | null>(null);
  const progressRef = useRef<{ progress: DesktopLyricsProgress; receivedAt: number } | null>(null);
  const [content, setContent] = useState<DesktopLyricsContent | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [durationMs, setDurationMs] = useState(0);
  const [playMode, setPlayMode] = useState<PlayMode>(PlayMode.Sequence);
  /** 每次收到进度消息时调用，用于暂停状态下（如拖动进度条）刷新显示 */
  const progressListenerRef = useRef<VoidFunction | null>(null);

  useEffect(() => {
    const channel = createDesktopLyricsChannel();
    channelRef.current = channel;

    channel.onmessage = ev => {
      const message = ev.data as DesktopLyricsMessageFromMain;
      if (message?.from !== "main") return;

      if (message.type === "content") {
        setContent(message.content);
      } else if (message.type === "progress") {
        progressRef.current = { progress: message.progress, receivedAt: performance.now() };
        setIsPlaying(message.progress.isPlaying);
        setDurationMs(message.progress.duration * 1000);
        setPlayMode(message.progress.playMode);
        progressListenerRef.current?.();
      }
    };

    const init: DesktopLyricsMessageFromLyrics = { from: "lyrics", type: "init" };
    channel.postMessage(init);

    return () => {
      channel.close();
      channelRef.current = null;
    };
  }, []);

  const sendCommand = useCallback((command: DesktopLyricsCommand) => {
    const message: DesktopLyricsMessageFromLyrics = { from: "lyrics", type: "command", command };
    channelRef.current?.postMessage(message);
  }, []);

  /** 估算当前播放时间（秒）：播放中按速率从最近一次进度外推 */
  const getCurrentTime = useCallback(() => {
    const snapshot = progressRef.current;
    if (!snapshot) return 0;
    const { progress, receivedAt } = snapshot;
    if (!progress.isPlaying) return progress.currentTime;

    const elapsed = ((performance.now() - receivedAt) / 1000) * progress.rate;
    return progress.currentTime + Math.min(MAX_EXTRAPOLATE_SECONDS, Math.max(0, elapsed));
  }, []);

  return { content, isPlaying, durationMs, playMode, sendCommand, getCurrentTime, progressListenerRef };
}
