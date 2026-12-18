import { ipcMain } from "electron";
import log from "electron-log";
import crypto from "node:crypto";
import fsp from "node:fs/promises";
import path from "node:path";

import { channel } from "./channel";
import { readAudioCover } from "./download/audio-tags";
import { resolveLocalPath } from "./lyrics";

const exts = new Set([".mp3", ".flac", ".wav", ".m4a", ".aac", ".ogg", ".wma", ".aiff"]);

async function walk(dir: string, list: string[]) {
  try {
    const entries = await fsp.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isDirectory()) continue;
      const full = path.join(dir, entry.name);
      const ext = path.extname(entry.name).toLowerCase();
      if (exts.has(ext)) {
        list.push(full);
      }
    }
  } catch (err) {
    log.error("[local-music] walk error:", err);
  }
}

function toSafeTitle(filePath: string, metaTitle?: string) {
  if (metaTitle && metaTitle.trim()) return metaTitle.trim();
  return path.parse(filePath).name;
}

/** 标签歌手：优先 artist，缺失时用 artists 拼接；空串视为缺失 */
function toArtist(common?: { artist?: string; artists?: string[] }) {
  const artist = common?.artist?.trim() || common?.artists?.filter(Boolean).join("/").trim();
  return artist || undefined;
}

function isErrnoException(value: unknown): value is NodeJS.ErrnoException {
  return typeof value === "object" && value !== null && "code" in value;
}

/** 同时解析的文件数：标签解析以 IO 为主，适度并发即可显著缩短扫描时间 */
const SCAN_CONCURRENCY = 8;

/** 以有限并发对 items 逐个执行 fn，结果按原顺序返回 */
async function mapWithConcurrency<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

async function readLocalMusicItem(
  parseFile: (typeof import("music-metadata"))["parseFile"],
  dir: string,
  file: string,
): Promise<LocalMusicItem | null> {
  try {
    const stat = await fsp.stat(file);
    let canonicalPath = file;
    try {
      canonicalPath = await fsp.realpath(file);
    } catch (err) {
      log.error("[local-music] realpath error:", file, err);
    }
    // 扫描结果不含封面（封面由 readCover 按需读取），跳过图片解码
    const meta = await parseFile(file, { skipCovers: true }).catch(() => null);
    const duration = meta?.format?.duration && Number.isFinite(meta.format.duration) ? meta.format.duration : undefined;
    const format = (path.extname(file).slice(1) || "").toLowerCase();
    return {
      id: crypto.createHash("md5").update(canonicalPath.toLowerCase(), "utf8").digest("hex"),
      path: file,
      dir,
      title: toSafeTitle(file, meta?.common?.title),
      artist: toArtist(meta?.common),
      album: meta?.common?.album?.trim() || undefined,
      size: stat.size,
      format,
      duration,
      createdTime: stat.birthtimeMs || stat.mtimeMs,
    };
  } catch (err) {
    log.error("[local-music] parse file error:", file, err);
    return null;
  }
}

export function registerLocalMusicHandlers() {
  ipcMain.handle(channel.localMusic.scan, async (_, dirs: string[]) => {
    const result: LocalMusicItem[] = [];
    if (!Array.isArray(dirs) || !dirs.length) return result;
    try {
      const entries: { dir: string; file: string }[] = [];
      for (const dir of dirs) {
        const files: string[] = [];
        await walk(dir, files);
        for (const file of files) {
          entries.push({ dir, file });
        }
      }
      if (!entries.length) return result;

      const { parseFile } = await import("music-metadata");
      const items = await mapWithConcurrency(entries, SCAN_CONCURRENCY, ({ dir, file }) =>
        readLocalMusicItem(parseFile, dir, file),
      );
      for (const item of items) {
        if (item) result.push(item);
      }
    } catch (err) {
      log.error("[local-music] scan error:", err);
    }
    return result;
  });

  ipcMain.handle(channel.localMusic.deleteFile, async (_, filePath: string) => {
    if (!filePath) return false;
    try {
      const stat = await fsp.stat(filePath);
      if (!stat.isFile()) return false;
      await fsp.unlink(filePath);
      return true;
    } catch (err) {
      if (isErrnoException(err) && err.code === "ENOENT") return false;
      log.error("[local-music] delete file error:", filePath, err);
      return false;
    }
  });

  ipcMain.handle(channel.localMusic.readCover, async (_, filePathOrUrl: string) => {
    if (!filePathOrUrl) return null;
    const cover = await readAudioCover(resolveLocalPath(filePathOrUrl));
    return cover ? `data:${cover.mime};base64,${cover.base64}` : null;
  });
}
