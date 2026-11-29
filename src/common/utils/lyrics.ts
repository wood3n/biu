const timeTagPattern = /\[(\d{1,2}):(\d{1,2})(?:\.(\d{1,3}))?\]/g;
/** LRC 全局偏移标签，单位毫秒；正值表示歌词整体提前 */
const offsetTagPattern = /^\s*\[offset:\s*([+-]?\d+)\s*\]\s*$/im;

/** 最后一句没有下一句可参照时，假定其持续的时长（毫秒） */
const LAST_LINE_FALLBACK_MS = 5000;

/**
 * 解析 LRC 文本为按时间升序的歌词行。
 * 一行带多个时间标签时会展开为多行；无文本的行被丢弃。
 * 支持 `[offset:±ms]`：正值整体提前，负值整体推后。
 */
export function parseLrc(raw?: string | null): LyricLine[] {
  if (!raw) return [];

  const offsetMatch = offsetTagPattern.exec(raw);
  const offsetMs = offsetMatch ? Number(offsetMatch[1]) || 0 : 0;

  const result: LyricLine[] = [];
  const lines = raw.split(/\r?\n/);

  lines.forEach(line => {
    const text = line.replace(timeTagPattern, "").trim();
    if (!text) return;

    let match: RegExpExecArray | null;
    while ((match = timeTagPattern.exec(line)) !== null) {
      const minutes = Number(match[1]);
      const seconds = Number(match[2]);
      const millis = match[3] ? Number(match[3].padEnd(3, "0")) : 0;

      if (Number.isNaN(minutes) || Number.isNaN(seconds) || Number.isNaN(millis)) continue;

      const time = Math.max(0, minutes * 60 * 1000 + seconds * 1000 + millis - offsetMs);
      result.push({ time, text });
    }

    timeTagPattern.lastIndex = 0;
  });

  return result.toSorted((a, b) => a.time - b.time);
}

/**
 * 当前时间对应的歌词行下标。
 * 无歌词返回 -1；时间早于第一句时返回 0（与全屏歌词的既有行为一致）。
 */
export function findActiveLyricIndex(lyrics: LyricLine[], currentMs: number): number {
  if (!lyrics.length) return -1;
  for (let i = lyrics.length - 1; i >= 0; i -= 1) {
    if (currentMs >= lyrics[i].time) return i;
  }
  return 0;
}

/**
 * 指定歌词行的演唱进度，范围 [0, 1]。
 * 以该行到下一行的时间差作为该行时长；最后一行以歌曲总时长（缺失时用固定时长）作为结束。
 */
export function getLyricLineProgress(lyrics: LyricLine[], index: number, currentMs: number, durationMs?: number) {
  const line = lyrics[index];
  if (!line) return 0;

  const next = lyrics[index + 1];
  let end = next ? next.time : line.time + LAST_LINE_FALLBACK_MS;
  if (!next && durationMs && durationMs > line.time) {
    end = Math.min(end, durationMs);
  }

  const span = end - line.time;
  if (span <= 0) return currentMs >= line.time ? 1 : 0;

  return Math.min(1, Math.max(0, (currentMs - line.time) / span));
}

/** 翻译歌词按时间建索引，便于与原文逐行对应 */
export function buildTranslationMap(translated: LyricLine[]) {
  const map = new Map<number, string>();
  translated.forEach(item => {
    map.set(item.time, item.text);
  });
  return map;
}
