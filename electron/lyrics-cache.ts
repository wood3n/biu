import log from "electron-log";
import { debounce } from "es-toolkit";

import { lyricsCacheStore } from "./store";

/**
 * 歌词缓存的内存副本。
 * 渲染端按条读写，避免每次切歌/调整偏移都在 IPC 上传输并整体重写整个缓存文件；
 * 写入后延迟落盘，退出前由 flushLyricsCache 兜底。
 */
let cache: Record<string, MusicLyrics> | null = null;
let dirty = false;

const PERSIST_DELAY = 1000;

function load() {
  if (!cache) {
    try {
      cache = { ...lyricsCacheStore.store };
    } catch (err) {
      log.error("[lyrics-cache] load error:", err);
      cache = {};
    }
  }
  return cache;
}

/** 立即把内存副本写入磁盘（仅在有未保存的修改时） */
export function flushLyricsCache() {
  persist.cancel();
  if (!dirty || !cache) return;
  dirty = false;
  try {
    lyricsCacheStore.store = cache;
  } catch (err) {
    log.error("[lyrics-cache] persist error:", err);
  }
}

const persist = debounce(flushLyricsCache, PERSIST_DELAY);

function markDirty() {
  dirty = true;
  persist();
}

export function getLyricsCache(): Record<string, MusicLyrics> {
  return load();
}

export function getLyricsCacheItem(key: string): MusicLyrics | null {
  if (!key) return null;
  return load()[key] ?? null;
}

/** 将 patch 合并进指定条目；传 null 删除该条目 */
export function setLyricsCacheItem(key: string, patch: Partial<MusicLyrics> | null) {
  if (!key) return;
  const store = load();
  if (patch === null) {
    if (!(key in store)) return;
    delete store[key];
  } else {
    store[key] = { ...store[key], ...patch };
  }
  markDirty();
}

/** 兼容旧的整体写入：与 electron-store 的 set(object) 一致，按 key 合并 */
export function mergeLyricsCache(value: Record<string, MusicLyrics>) {
  Object.assign(load(), value);
  markDirty();
}

export function clearLyricsCache() {
  persist.cancel();
  cache = {};
  dirty = false;
  lyricsCacheStore.clear();
}
