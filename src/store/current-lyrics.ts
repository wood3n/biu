import { addToast } from "@heroui/react";
import { debounce } from "es-toolkit";
import { create } from "zustand";

import type { WebPlayerParams } from "@/service/web-player";

import { parseLrc } from "@/common/utils/lyrics";
import { getLyricsByBili } from "@/components/lyrics/get-lyrics";
import { usePlayList } from "@/store/play-list";
import { StoreNameMap } from "@shared/store";

type PlayItem = ReturnType<ReturnType<typeof usePlayList.getState>["getPlayItem"]>;

const DEFAULT_LYRICS_FONT_SIZE = 20;
const DEFAULT_LYRICS_OFFSET = 0;

/** 当前曲目是否为本地文件 */
const isLocalItem = (item?: PlayItem) => item?.source === "local";

/**
 * 统一的歌词缓存键：
 * - 本地文件用其 id（文件路径 MD5），与来源无关地稳定标识；
 * - B 站在线曲目沿用 `${bvid}-${cid}`。
 * 返回 null 表示信息不足、无法定位。
 */
const getLyricsKey = (item?: PlayItem): string | null => {
  if (!item) return null;
  if (isLocalItem(item)) return item.id ?? null;
  if (item.bvid && item.cid) return `${item.bvid}-${item.cid}`;
  return null;
};

interface State {
  /** 已加载歌词所属的 playId，用于判断是否需要重新加载 */
  loadedPlayId?: string;
  lyrics: LyricLine[];
  translatedLyrics: LyricLine[];
  /** 歌词时间偏移（毫秒），正数表示歌词提前 */
  offset: number;
  /** 全屏歌词字号 */
  fontSize: number;
  isLoading: boolean;
  /** 当前使用歌词的组件数量；为 0 时不在切歌时加载，避免无谓请求 */
  subscribers: number;
}

interface Action {
  /** 声明使用当前歌词，返回释放函数 */
  acquire: () => VoidFunction;
  /** 重新加载当前曲目的歌词 */
  reload: () => Promise<void>;
  setOffset: (offset: number) => void;
  setFontSize: (fontSize: number) => void;
  /** 采用外部搜索得到的歌词（LRC 文本） */
  adopt: (lyricsText?: string, tLyricsText?: string) => void;
}

const persistPreference = debounce(async (playItem: PlayItem, offset: number, fontSize: number) => {
  try {
    const key = getLyricsKey(playItem);
    if (!key) return;
    const store = await window.electron.getStore(StoreNameMap.LyricsCache);
    const prev = store?.[key] || {};

    await window.electron.setStore(StoreNameMap.LyricsCache, {
      ...(store || {}),
      [key]: {
        ...prev,
        offset: offset ?? 0,
        fontSize: fontSize ?? 0,
      },
    });
  } catch {
    addToast({ color: "danger", title: "保存失败" });
  }
}, 500);

const loadCachedLyrics = async (playItem: PlayItem) => {
  const key = getLyricsKey(playItem);
  if (!key) return null;

  const store = await window.electron.getStore(StoreNameMap.LyricsCache);
  if (!store || typeof store !== "object") return null;

  return store[key] ?? null;
};

/** 每次加载递增，用于丢弃过期的异步结果 */
let loadToken = 0;

export const useCurrentLyrics = create<State & Action>((set, get) => ({
  lyrics: [],
  translatedLyrics: [],
  offset: DEFAULT_LYRICS_OFFSET,
  fontSize: DEFAULT_LYRICS_FONT_SIZE,
  isLoading: false,
  subscribers: 0,

  acquire: () => {
    set(s => ({ subscribers: s.subscribers + 1 }));
    if (get().loadedPlayId !== usePlayList.getState().playId) {
      void get().reload();
    }

    let released = false;
    return () => {
      if (released) return;
      released = true;
      set(s => ({ subscribers: Math.max(0, s.subscribers - 1) }));
    };
  },

  reload: async () => {
    const token = ++loadToken;
    const isStale = () => token !== loadToken;
    const { playId } = usePlayList.getState();
    const playItem = usePlayList.getState().getPlayItem();

    set({
      loadedPlayId: playId,
      lyrics: [],
      translatedLyrics: [],
      offset: DEFAULT_LYRICS_OFFSET,
      fontSize: DEFAULT_LYRICS_FONT_SIZE,
      isLoading: false,
    });

    // 本地文件：偏好（offset/字号）从 Store 读取，歌词正文从文件内嵌标签读取
    if (isLocalItem(playItem)) {
      set({ isLoading: true });
      try {
        const cached = await loadCachedLyrics(playItem);
        if (isStale()) return;
        set({
          offset: typeof cached?.offset === "number" ? cached.offset : DEFAULT_LYRICS_OFFSET,
          fontSize: typeof cached?.fontSize === "number" ? cached.fontSize : DEFAULT_LYRICS_FONT_SIZE,
        });

        const source = playItem?.audioUrl;
        const embedded = source ? await window.electron.readLocalLyrics(source) : null;
        if (isStale()) return;
        set({ lyrics: parseLrc(embedded), translatedLyrics: [] });
      } catch {
        if (isStale()) return;
        set({ lyrics: [], translatedLyrics: [] });
      } finally {
        if (!isStale()) set({ isLoading: false });
      }
      return;
    }

    if (!playItem?.cid) return;

    const cidAsNumber = Number(playItem.cid);
    if (Number.isNaN(cidAsNumber)) return;

    set({ isLoading: true });

    try {
      const cached = await loadCachedLyrics(playItem);
      if (isStale()) return;

      if (cached) {
        set({
          offset: typeof cached.offset === "number" ? cached.offset : DEFAULT_LYRICS_OFFSET,
          fontSize: typeof cached.fontSize === "number" ? cached.fontSize : DEFAULT_LYRICS_FONT_SIZE,
        });
        if (cached.lyrics || cached.tLyrics) {
          set({ lyrics: parseLrc(cached.lyrics), translatedLyrics: parseLrc(cached.tLyrics) });
          return;
        }
      }

      const params: WebPlayerParams = { cid: cidAsNumber };

      if (playItem.bvid) params.bvid = playItem.bvid;

      const aidAsNumber = playItem.aid ? Number(playItem.aid) : undefined;
      if (aidAsNumber && !Number.isNaN(aidAsNumber)) {
        params.aid = aidAsNumber;
      }

      const body = await getLyricsByBili(params);
      if (isStale()) return;

      set({ lyrics: body?.length ? body : [], translatedLyrics: [] });
    } catch {
      if (isStale()) return;
      set({ lyrics: [], translatedLyrics: [] });
    } finally {
      if (!isStale()) set({ isLoading: false });
    }
  },

  setOffset: offset => {
    set({ offset });
    const playItem = usePlayList.getState().getPlayItem();
    if (!getLyricsKey(playItem)) return;
    void persistPreference(playItem, offset, get().fontSize);
  },

  setFontSize: fontSize => {
    set({ fontSize });
    const playItem = usePlayList.getState().getPlayItem();
    if (!getLyricsKey(playItem)) return;
    void persistPreference(playItem, get().offset, fontSize);
  },

  adopt: (lyricsText, tLyricsText) => {
    if (!lyricsText) return;
    set({
      lyrics: parseLrc(lyricsText),
      translatedLyrics: tLyricsText ? parseLrc(tLyricsText) : [],
    });
  },
}));

// 切歌时，仅在有使用方的情况下加载新歌词
usePlayList.subscribe((state, prev) => {
  if (state.playId === prev.playId) return;
  const { subscribers, reload } = useCurrentLyrics.getState();
  if (subscribers > 0) {
    void reload();
  } else {
    // 无使用方时作废已加载内容，下次 acquire 时重新加载
    loadToken += 1;
    useCurrentLyrics.setState({ loadedPlayId: undefined });
  }
});
