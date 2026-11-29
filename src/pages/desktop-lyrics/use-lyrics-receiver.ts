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
/** 本地时钟与上报进度相差超过该值（秒）视为跳转，直接对齐 */
const RESYNC_THRESHOLD_SECONDS = 0.35;
/** 小偏差时每次只修正其中一部分，避免高亮来回抖动 */
const DRIFT_CORRECTION = 0.15;

/** 歌词窗口本地播放时钟：从 base 开始按 rate 走，last 保证播放中时间单调不减 */
interface LocalClock {
  base: number;
  at: number;
  rate: number;
  isPlaying: boolean;
  last: number;
}

function readClock(clock: LocalClock, now: number) {
  if (!clock.isPlaying) return clock.base;
  const elapsed = ((now - clock.at) / 1000) * clock.rate;
  return clock.base + Math.min(MAX_EXTRAPOLATE_SECONDS, Math.max(0, elapsed));
}

/** 收到进度上报后更新本地时钟：跳转、暂停/播放、变速时直接对齐，否则平滑修正 */
function syncClock(clock: LocalClock | null, progress: DesktopLyricsProgress, now: number): LocalClock {
  const reported = progress.currentTime;
  const hardSync = (): LocalClock => ({
    base: reported,
    at: now,
    rate: progress.rate,
    isPlaying: progress.isPlaying,
    last: reported,
  });

  if (!clock || !clock.isPlaying || !progress.isPlaying || clock.rate !== progress.rate) return hardSync();

  const predicted = readClock(clock, now);
  const diff = reported - predicted;
  if (Math.abs(diff) > RESYNC_THRESHOLD_SECONDS) return hardSync();

  return { ...clock, base: predicted + diff * DRIFT_CORRECTION, at: now };
}

/**
 * 歌词窗口侧：接收主窗口同步的歌词与进度，并提供平滑的当前播放时间估算。
 */
export function useLyricsReceiver() {
  const channelRef = useRef<BroadcastChannel | null>(null);
  const clockRef = useRef<LocalClock | null>(null);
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
        clockRef.current = syncClock(clockRef.current, message.progress, performance.now());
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

  /** 估算当前播放时间（秒）：播放中按本地时钟外推，且不回退 */
  const getCurrentTime = useCallback(() => {
    const clock = clockRef.current;
    if (!clock) return 0;
    const time = readClock(clock, performance.now());
    if (!clock.isPlaying) return time;
    clock.last = Math.max(clock.last, time);
    return clock.last;
  }, []);

  return { content, isPlaying, durationMs, playMode, sendCommand, getCurrentTime, progressListenerRef };
}
