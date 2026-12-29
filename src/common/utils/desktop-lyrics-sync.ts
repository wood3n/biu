import { shallow } from "zustand/shallow";

import { type PlayMode, SEEK_STEP } from "@/common/constants/audio";
import { useCurrentLyrics } from "@/store/current-lyrics";
import { usePlayList } from "@/store/play-list";
import { usePlayProgress } from "@/store/play-progress";

const CHANNEL_NAME = "desktop-lyrics-sync-channel";

export type DesktopLyricsCommand = "prev" | "next" | "togglePlay" | "seekBackward" | "seekForward" | "togglePlayMode";

/** 歌词内容快照：切歌、换歌词、调整偏移时发送 */
export interface DesktopLyricsContent {
  playId?: string;
  title?: string;
  lyrics: LyricLine[];
  translatedLyrics: LyricLine[];
  /** 歌词偏移（毫秒） */
  offset: number;
  isLoading: boolean;
}

/** 播放进度快照：进度、播放状态变化时发送 */
export interface DesktopLyricsProgress {
  /** 秒 */
  currentTime: number;
  /** 秒 */
  duration: number;
  isPlaying: boolean;
  rate: number;
  playMode: PlayMode;
}

export type DesktopLyricsMessageFromMain =
  | { from: "main"; type: "content"; content: DesktopLyricsContent }
  | { from: "main"; type: "progress"; progress: DesktopLyricsProgress };

export type DesktopLyricsMessageFromLyrics =
  | { from: "lyrics"; type: "init" }
  | { from: "lyrics"; type: "command"; command: DesktopLyricsCommand };

export function createDesktopLyricsChannel() {
  return new BroadcastChannel(CHANNEL_NAME);
}

function getContent(): DesktopLyricsContent {
  const { lyrics, translatedLyrics, offset, isLoading } = useCurrentLyrics.getState();
  const { playId, getPlayItem } = usePlayList.getState();
  const playItem = getPlayItem();

  return {
    playId,
    title: playItem?.pageTitle || playItem?.title,
    lyrics,
    translatedLyrics,
    offset,
    isLoading,
  };
}

function getProgress(): DesktopLyricsProgress {
  const { isPlaying, duration, rate, playMode } = usePlayList.getState();
  return {
    currentTime: Number(usePlayProgress.getState().currentTime ?? 0),
    duration: Number(duration ?? 0),
    isPlaying,
    rate: rate || 1,
    playMode,
  };
}

function runCommand(command: DesktopLyricsCommand) {
  const player = usePlayList.getState();
  switch (command) {
    case "prev":
      void player.prev();
      break;
    case "next":
      void player.next();
      break;
    case "togglePlay":
      void player.togglePlay();
      break;
    case "seekBackward":
      player.seekBy(-SEEK_STEP);
      break;
    case "seekForward":
      player.seekBy(SEEK_STEP);
      break;
    case "togglePlayMode":
      player.togglePlayMode();
      break;
  }
}

/**
 * 主窗口侧：把当前歌词与播放进度同步给桌面歌词窗口，并执行其发来的播放控制命令。
 * 返回停止函数。
 */
export function startDesktopLyricsSync(): VoidFunction {
  const channel = createDesktopLyricsChannel();
  const releaseLyrics = useCurrentLyrics.getState().acquire();

  const post = (message: DesktopLyricsMessageFromMain) => channel.postMessage(message);
  const postContent = () => post({ from: "main", type: "content", content: getContent() });
  const postProgress = () => post({ from: "main", type: "progress", progress: getProgress() });

  channel.onmessage = ev => {
    const message = ev.data as DesktopLyricsMessageFromLyrics;
    if (message?.from !== "lyrics") return;

    if (message.type === "init") {
      postContent();
      postProgress();
      return;
    }

    if (message.type === "command") {
      runCommand(message.command);
    }
  };

  const unsubscribeLyrics = useCurrentLyrics.subscribe((state, prev) => {
    if (
      state.lyrics !== prev.lyrics ||
      state.translatedLyrics !== prev.translatedLyrics ||
      state.offset !== prev.offset ||
      state.isLoading !== prev.isLoading
    ) {
      postContent();
    }
  });

  const unsubscribePlayList = usePlayList.subscribe((state, prev) => {
    if (state.playId !== prev.playId) {
      postContent();
    }
    if (
      !shallow(
        { isPlaying: state.isPlaying, duration: state.duration, rate: state.rate, playMode: state.playMode },
        { isPlaying: prev.isPlaying, duration: prev.duration, rate: prev.rate, playMode: prev.playMode },
      )
    ) {
      postProgress();
    }
  });

  const unsubscribeProgress = usePlayProgress.subscribe((state, prev) => {
    if (state.currentTime !== prev.currentTime) {
      postProgress();
    }
  });

  // 窗口可能已先于同步启动加载完成，主动推送一次
  postContent();
  postProgress();

  return () => {
    unsubscribeLyrics();
    unsubscribePlayList();
    unsubscribeProgress();
    releaseLyrics();
    channel.close();
  };
}
