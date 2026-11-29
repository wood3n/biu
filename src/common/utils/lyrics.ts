import { clamp } from "es-toolkit/math";

const timeTagPattern = /\[(\d{1,2}):(\d{1,2})(?:\.(\d{1,3}))?\]/g;
/** Enhanced LRC 逐字时间标签，如 `<00:12.34>` */
const wordTagPattern = /<(\d{1,2}):(\d{1,2})(?:\.(\d{1,3}))?>/g;
/** LRC 全局偏移标签，单位毫秒；正值表示歌词整体提前 */
const offsetTagPattern = /^\s*\[offset:\s*([+-]?\d+)\s*\]\s*$/im;

/** 最后一句没有下一句可参照时，假定其持续的时长（毫秒） */
const LAST_LINE_FALLBACK_MS = 5000;
/** 逐字歌词最后一个字缺少结束标签时，假定其最长持续时长（毫秒） */
const LAST_WORD_FALLBACK_MS = 1000;

/** 无逐字时间时估算一句演唱时长：基础时长 + 每个发音单位的时长 */
const SUNG_BASE_MS = 800;
const SUNG_PER_UNIT_MS = 380;
const SUNG_MIN_MS = 1500;
/** 拉丁语系一个单词约折算的发音单位 */
const LATIN_WORD_UNITS = 1.2;
const cjkCharPattern = /[぀-ヿ㐀-鿿가-힯豈-﫿]/g;
const latinWordPattern = /[\p{L}\p{N}']+/gu;

/** 翻译与原文时间不完全一致时（如逐字歌词配普通翻译），允许的最大时间差（毫秒） */
const TRANSLATION_TOLERANCE_MS = 600;

function toMs(minutes: string, seconds: string, millis?: string) {
  const value = Number(minutes) * 60 * 1000 + Number(seconds) * 1000 + (millis ? Number(millis.padEnd(3, "0")) : 0);
  return Number.isNaN(value) ? null : value;
}

interface RawWord {
  /** 绝对时间；null 表示位于首个逐字标签之前，取行时间 */
  time: number | null;
  /** 下一个逐字标签的时间，作为该字的结束 */
  end: number | null;
  text: string;
}

/**
 * 拆分一行（已去掉行时间标签）中的逐字标签。
 * 没有逐字标签时 words 为 undefined。
 */
function parseWordTags(body: string): { text: string; words?: RawWord[] } {
  const matches = [...body.matchAll(wordTagPattern)];
  if (!matches.length) return { text: body.trim() };

  const segments: { time: number | null; text: string }[] = [];
  segments.push({ time: null, text: body.slice(0, matches[0].index) });
  matches.forEach((match, i) => {
    const start = match.index + match[0].length;
    const stop = i + 1 < matches.length ? matches[i + 1].index : body.length;
    segments.push({ time: toMs(match[1], match[2], match[3]), text: body.slice(start, stop) });
  });

  const words: RawWord[] = [];
  segments.forEach((segment, i) => {
    if (!segment.text) return;
    words.push({ time: segment.time, end: segments[i + 1]?.time ?? null, text: segment.text });
  });

  // 去掉首尾的空白字，并修剪首尾字，使各字拼接后与整行文本一致
  while (words.length && !words[0].text.trim()) words.shift();
  while (words.length && !words[words.length - 1].text.trim()) words.pop();
  if (!words.length) return { text: "" };
  words[0].text = words[0].text.trimStart();
  words[words.length - 1].text = words[words.length - 1].text.trimEnd();

  return { text: words.map(w => w.text).join(""), words };
}

/**
 * 解析 LRC 文本为按时间升序的歌词行。
 * 一行带多个时间标签时会展开为多行；无文本的行被丢弃。
 * 支持 `[offset:±ms]`：正值整体提前，负值整体推后。
 * 支持 Enhanced LRC 逐字标签 `<mm:ss.xx>`，解析结果放在 `words` 中。
 */
export function parseLrc(raw?: string | null): LyricLine[] {
  if (!raw) return [];

  const offsetMatch = offsetTagPattern.exec(raw);
  const offsetMs = offsetMatch ? Number(offsetMatch[1]) || 0 : 0;

  const result: LyricLine[] = [];
  const lines = raw.split(/\r?\n/);

  lines.forEach(line => {
    const { text, words } = parseWordTags(line.replace(timeTagPattern, ""));
    if (!text) return;

    const lineTimes: number[] = [];
    for (const match of line.matchAll(timeTagPattern)) {
      const time = toMs(match[1], match[2], match[3]);
      if (time !== null) lineTimes.push(time);
    }

    lineTimes.forEach(lineTime => {
      const time = Math.max(0, lineTime - offsetMs);
      const item: LyricLine = { time, text };
      if (words) {
        // 逐字标签按首个行时间书写；同一行展开到其他时间时整体平移
        const shift = lineTime - lineTimes[0];
        item.words = words.map(word => {
          const start = Math.max(0, (word.time ?? lineTimes[0]) + shift - offsetMs);
          const end = word.end === null ? null : Math.max(start, word.end + shift - offsetMs);
          return { time: start, duration: end === null ? -1 : end - start, text: word.text };
        });
      }
      result.push(item);
    });
  });

  const sorted = result.toSorted((a, b) => a.time - b.time);

  // 缺少结束标签的字：以下一句开始为界，且不超过固定时长
  sorted.forEach((line, i) => {
    line.words?.forEach(word => {
      if (word.duration >= 0) return;
      const nextTime = sorted[i + 1]?.time;
      const limit = nextTime !== undefined && nextTime > word.time ? nextTime - word.time : LAST_WORD_FALLBACK_MS;
      word.duration = Math.min(limit, LAST_WORD_FALLBACK_MS);
    });
  });

  return sorted;
}

/** 去掉逐字时间标签，用于展示原始歌词文本 */
export function stripWordTags(raw: string) {
  return raw.replace(wordTagPattern, "");
}

function formatLrcTime(ms: number) {
  const total = Math.max(0, Math.round(ms / 10));
  const minutes = Math.floor(total / 6000);
  const seconds = Math.floor((total % 6000) / 100);
  const centis = total % 100;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}.${String(centis).padStart(2, "0")}`;
}

const yrcLinePattern = /^\[(\d+),(\d+)\]/;
const yrcWordPattern = /\((\d+),(\d+),-?\d+\)/g;
/** 相邻两字间隔超过该值（毫秒）时写入单独的结束标签，避免前一个字被拉长 */
const YRC_GAP_MS = 30;

/**
 * 网易云逐字歌词（yrc）转为 Enhanced LRC 文本：
 * `[行开始,行时长](字开始,字时长,0)字...` -> `[mm:ss.xx]<mm:ss.xx>字<mm:ss.xx>字...<结束>`。
 * 以 `{` 开头的元信息行（作词、作曲等）被忽略。
 */
export function yrcToLrc(yrc?: string | null): string {
  if (!yrc) return "";

  const out: string[] = [];
  yrc.split(/\r?\n/).forEach(line => {
    const head = yrcLinePattern.exec(line);
    if (!head) return;

    const matches = [...line.matchAll(yrcWordPattern)];
    if (!matches.length) return;

    let text = `[${formatLrcTime(Number(head[1]))}]`;
    let prevEnd: number | null = null;
    matches.forEach((match, i) => {
      const start = Number(match[1]);
      const duration = Number(match[2]);
      const stop = i + 1 < matches.length ? matches[i + 1].index : line.length;
      const word = line.slice(match.index + match[0].length, stop);

      if (prevEnd !== null && start - prevEnd > YRC_GAP_MS) {
        text += `<${formatLrcTime(prevEnd)}>`;
      }
      text += `<${formatLrcTime(start)}>${word}`;
      prevEnd = start + duration;
    });
    if (prevEnd !== null) text += `<${formatLrcTime(prevEnd)}>`;

    out.push(text);
  });

  return out.join("\n");
}

/**
 * 从网易云歌词接口结果中挑选歌词：有逐字歌词（yrc）时优先使用并转为 Enhanced LRC，
 * 翻译相应优先取与 yrc 对齐的 ytlrc。
 */
export function pickNeteaseLyrics(res?: GetLyricsByNeteaseResponse | null) {
  const wordLevel = yrcToLrc(res?.yrc?.lyric);
  const translation = res?.tlyric?.lyric?.trim() || "";
  if (wordLevel) {
    return { lyrics: wordLevel, tLyrics: res?.ytlrc?.lyric?.trim() || translation };
  }
  return { lyrics: res?.lrc?.lyric?.trim() || res?.klyric?.lyric?.trim() || "", tLyrics: translation };
}

/**
 * 当前时间对应的歌词行下标。
 * 无歌词返回 -1；时间早于第一句时返回 0（与全屏歌词的既有行为一致）。
 */
export function findActiveLyricIndex(lyrics: LyricLine[], currentMs: number): number {
  if (!lyrics.length) return -1;
  // 歌词已按时间排序（parseLyrics 保证）：二分查找最后一个 time <= currentMs 的行，桌面歌词逐帧调用
  let lo = 0;
  let hi = lyrics.length - 1;
  let found = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lyrics[mid].time <= currentMs) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
}

/** 估算一句歌词的演唱时长（毫秒）：中日韩字符按字计，其他文字按单词计 */
export function estimateSungDuration(text: string) {
  const cjk = text.match(cjkCharPattern)?.length ?? 0;
  const latin = text.replace(cjkCharPattern, " ").match(latinWordPattern)?.length ?? 0;
  const units = cjk + latin * LATIN_WORD_UNITS;
  return Math.max(SUNG_MIN_MS, SUNG_BASE_MS + units * SUNG_PER_UNIT_MS);
}

export interface LyricSweep {
  /** 正在演唱的字下标；无逐字时间的行为 -1 */
  wordIndex: number;
  /** 有逐字时间时为该字内的进度，否则为整行进度，范围 [0, 1] */
  progress: number;
}

/** 按行缓存估算的演唱时长：getLyricSweep 每帧调用，避免重复正则匹配 */
const sungDurationCache = new WeakMap<LyricLine, number>();

function cachedSungDuration(line: LyricLine) {
  let ms = sungDurationCache.get(line);
  if (ms === undefined) {
    ms = estimateSungDuration(line.text);
    sungDurationCache.set(line, ms);
  }
  return ms;
}

/**
 * 指定歌词行的演唱进度（卡拉OK扫描位置）。
 * - 有逐字时间：定位到正在唱的字，并给出字内进度；字间停顿时停在上一个字末尾。
 * - 无逐字时间：以「到下一句的时间差」与「按字数估算的演唱时长」中较小者作为扫描时长，
 *   避免间奏期间高亮缓慢爬行；最后一句以歌曲总时长（缺失时用固定时长）作为结束。
 */
export function getLyricSweep(lyrics: LyricLine[], index: number, currentMs: number, durationMs?: number): LyricSweep {
  const line = lyrics[index];
  if (!line) return { wordIndex: -1, progress: 0 };

  const words = line.words;
  if (words?.length) {
    let wordIndex = 0;
    for (let i = words.length - 1; i >= 0; i -= 1) {
      if (currentMs >= words[i].time) {
        wordIndex = i;
        break;
      }
    }
    const word = words[wordIndex];
    if (currentMs < word.time) return { wordIndex, progress: 0 };
    if (word.duration <= 0) return { wordIndex, progress: 1 };
    return { wordIndex, progress: clamp((currentMs - word.time) / word.duration, 0, 1) };
  }

  const next = lyrics[index + 1];
  let end = next ? next.time : line.time + LAST_LINE_FALLBACK_MS;
  if (!next && durationMs && durationMs > line.time) {
    end = Math.min(end, durationMs);
  }

  const span = Math.min(end - line.time, cachedSungDuration(line));
  if (span <= 0) return { wordIndex: -1, progress: currentMs >= line.time ? 1 : 0 };

  return { wordIndex: -1, progress: clamp((currentMs - line.time) / span, 0, 1) };
}

/**
 * 翻译查找：优先按时间精确匹配，否则取时间最接近且在容差内的一句。
 */
export function createTranslationLookup(translated: LyricLine[]) {
  const exact = new Map<number, string>();
  translated.forEach(item => {
    exact.set(item.time, item.text);
  });
  const sorted = translated.toSorted((a, b) => a.time - b.time);

  return (time: number): string | undefined => {
    const hit = exact.get(time);
    if (hit !== undefined) return hit;

    let lo = 0;
    let hi = sorted.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (sorted[mid].time < time) lo = mid + 1;
      else hi = mid - 1;
    }
    // lo 为第一个大于 time 的位置，比较其与前一项
    const prev = sorted[lo - 1];
    const next = sorted[lo];
    const best =
      prev && next ? (Math.abs(next.time - time) < Math.abs(prev.time - time) ? next : prev) : (prev ?? next);
    return best && Math.abs(best.time - time) <= TRANSLATION_TOLERANCE_MS ? best.text : undefined;
  };
}
