/**
 * 本地歌曲自动匹配歌词的纯逻辑：搜索词清洗、候选打分、置信分级、时间轴校验。
 * 不含任何 IO，便于单测；网络请求在 use-batch-match-lyrics.ts。
 */
import { parseLrc } from "@/common/utils/lyrics";

/** 默认时长容忍（秒） */
export const DEFAULT_TOLERANCE_SEC = 3;

/** 对本地歌曲的一种「歌名 + 歌手」解读；无标签文件名可能有两种拆法 */
export interface MatchQuery {
  title: string;
  artist?: string;
}

/** 两个歌词源的候选统一成同一结构 */
export interface LyricCandidate {
  source: "lrclib" | "netease";
  id: number;
  /** 主名 + 别名 / 译名，打分时取最相似者 */
  titles: string[];
  artists: string[];
  album?: string;
  durationSec?: number;
  /** LrcLib 搜索即带歌词；网易需二次请求，此处为空 */
  lyric?: string;
}

export type ArtistMatch = "match" | "mismatch" | "unknown";
export type Confidence = "high" | "low";

export interface ScoredCandidate {
  candidate: LyricCandidate;
  score: number;
  confidence: Confidence;
  titleSim: number;
  artist: ArtistMatch;
  durationDiff?: number;
  versionMismatch: number;
}

/** 本地歌曲参与打分的字段 */
export interface LocalSongInfo {
  durationSec?: number;
  album?: string;
}

// ---------------------------------------------------------------------------
// 文本归一化
// ---------------------------------------------------------------------------

/** 成对括号（半角/全角/方头），用于剥离括号内容 */
const BRACKET_PATTERN = /[([（【［{｛]([^)\]）】］}｝]*)[)\]）】］}｝]/g;

/** 括号内出现这些字样视为文件名杂质（音质、MV、格式等），整段去掉 */
const NOISE_PATTERN =
  /(\bmv\b|\bpv\b|official|官方|高清|超清|蓝光|无损|高音质|\bhq\b|\bhd\b|\b4k\b|\d{3,4}p\b|\d{2,4}\s*k(?:bps)?\b|\bflac\b|\bape\b|\bwav\b|\bmp3\b|歌词|动态|lyrics?|完整版|音频|\baudio\b|music\s*video|visualizer)/i;

/** 文件名开头的音轨号，如 `01. ` `03 - ` `12_` */
const TRACK_NO_PATTERN = /^\s*\d{1,3}\s*[.\-_、．]\s*/;

/** 「歌手 - 歌名」分隔符：半角连字符必须两侧有空格，避免拆开 `Re-Born` 这类歌名 */
const ARTIST_TITLE_SEPARATOR = /\s+[-–—~]\s+|\s*[－—]\s*/;

/** 多歌手分隔：符号（含文件名里常见的 `_`）+ feat./ft./x/vs 等（不拆 and/with，避免拆坏乐队名） */
const ARTIST_SPLIT_PATTERN = /\s*[/,，、;；&＆+_]\s*|\s+(?:feat\.?|ft\.?|featuring|x|×|vs\.?)\s+/i;

/** 统一全半角、大小写 */
function fold(s: string) {
  return s.normalize("NFKC").toLowerCase();
}

/**
 * 比较用归一化：全半角 + 小写 + 去括号内容 + 只留字母数字。
 * 去完为空（如整个标题都在括号里）则退回保留括号内容。
 */
export function normalizeForCompare(s?: string): string {
  if (!s) return "";
  const folded = fold(s);
  const strip = (x: string) => x.replace(/[^\p{L}\p{N}]/gu, "");
  return strip(folded.replace(BRACKET_PATTERN, " ")) || strip(folded);
}

/** 搜索用清洗：去杂质括号、音轨号、书名号，保留版本信息括号（Live 等供版本互斥判断） */
export function cleanTitle(raw: string): string {
  return raw
    .normalize("NFKC")
    .replace(BRACKET_PATTERN, (whole, inner: string) => (NOISE_PATTERN.test(inner) ? " " : whole))
    .replace(TRACK_NO_PATTERN, "")
    .replace(/[《》「」『』]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function fileBaseName(filePath: string) {
  const base = filePath.split(/[\\/]/).pop() ?? "";
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(0, dot) : base;
}

/**
 * 生成本地歌曲的若干种解读。
 * - 有歌手标签：直接用；若歌名其实是文件名「歌手 - 歌名」，去掉与歌手相同的那一半；
 * - 无标签且歌名来自文件名：按分隔符拆成两种顺序都试；
 * - 其余：只有歌名。
 */
export function buildQueries(song: { title: string; artist?: string; path: string }): MatchQuery[] {
  const title = cleanTitle(song.title);
  if (!title) return [];

  const titleFromFilename = song.title.trim() === fileBaseName(song.path).trim();
  const parts = titleFromFilename ? splitArtistTitle(title) : null;

  if (song.artist?.trim()) {
    const artist = song.artist.trim();
    if (parts) {
      const artistKey = normalizeForCompare(artist);
      if (normalizeForCompare(parts[0]) === artistKey) return [{ title: parts[1], artist }];
      if (normalizeForCompare(parts[1]) === artistKey) return [{ title: parts[0], artist }];
    }
    return [{ title, artist }];
  }

  if (parts) {
    return [
      { title: parts[1], artist: parts[0] },
      { title: parts[0], artist: parts[1] },
    ];
  }
  return [{ title }];
}

/** 按第一个分隔符拆成两半；拆不出或任一半为空返回 null */
function splitArtistTitle(s: string): [string, string] | null {
  const m = ARTIST_TITLE_SEPARATOR.exec(s);
  if (!m) return null;
  const left = s.slice(0, m.index).trim();
  const right = s.slice(m.index + m[0].length).trim();
  return left && right ? [left, right] : null;
}

/** 多歌手只取第一个：多个歌手名一起搜，LrcLib 往往一条都搜不到 */
export function firstArtist(artist?: string): string | undefined {
  return artist?.split(ARTIST_SPLIT_PATTERN)[0]?.trim() || undefined;
}

/**
 * 搜索关键词：歌名 + 第一个歌手（网易/LrcLib 的 q 对顺序不敏感，取第一种解读即可）。
 * 多种解读（文件名顺序不确定）时两半都可能是多歌手，两半都只取第一个名字。
 */
export function buildKeyword(queries: MatchQuery[]): string {
  const q = queries[0];
  if (!q) return "";
  const title = queries.length > 1 ? firstArtist(q.title) : q.title;
  return [title, firstArtist(q.artist)].filter(Boolean).join(" ");
}

// ---------------------------------------------------------------------------
// 相似度
// ---------------------------------------------------------------------------

function bigrams(s: string) {
  const list: string[] = [];
  for (let i = 0; i < s.length - 1; i += 1) list.push(s.slice(i, i + 2));
  return list;
}

/** Dice 系数（字符二元组），短串退化为相等判断 */
function dice(a: string, b: string) {
  if (a.length < 2 || b.length < 2) return a === b ? 1 : 0;
  const ga = bigrams(a);
  const gb = bigrams(b);
  const pool = new Map<string, number>();
  ga.forEach(g => pool.set(g, (pool.get(g) ?? 0) + 1));
  let hit = 0;
  gb.forEach(g => {
    const n = pool.get(g) ?? 0;
    if (n > 0) {
      hit += 1;
      pool.set(g, n - 1);
    }
  });
  return (2 * hit) / (ga.length + gb.length);
}

/** 歌名相似度 [0,1]：相等 1；包含按长度比 0.6~0.9；否则 Dice */
export function titleSimilarity(a?: string, b?: string): number {
  const na = normalizeForCompare(a);
  const nb = normalizeForCompare(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  const [short, long] = na.length <= nb.length ? [na, nb] : [nb, na];
  if (long.includes(short)) return 0.6 + 0.3 * (short.length / long.length);
  return dice(na, nb);
}

function splitArtists(list: (string | undefined)[]) {
  return list
    .flatMap(s => (s ? s.split(ARTIST_SPLIT_PATTERN) : []))
    .map(normalizeForCompare)
    .filter(Boolean);
}

/**
 * 等长且 ≥3 字、不同字数 ≤ 1/3：兜住繁简差异（周杰伦 / 周杰倫），
 * 不引入繁简转换字典；2 字名不放宽，避免「王菲 / 王非」误判。
 */
function nearlySame(a: string, b: string) {
  if (a.length !== b.length || a.length < 3) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) diff += 1;
  return diff <= Math.floor(a.length / 3);
}

/** 歌手比对：任一方缺失为 unknown；任一对相等/包含/近似（含繁简一字之差）为 match */
export function matchArtist(local: string | undefined, candidate: string[]): ArtistMatch {
  const la = splitArtists([local]);
  const ca = splitArtists(candidate);
  if (!la.length || !ca.length) return "unknown";
  const hit = la.some(a =>
    ca.some(
      b =>
        a === b ||
        (Math.min(a.length, b.length) >= 2 && (a.includes(b) || b.includes(a))) ||
        nearlySame(a, b) ||
        dice(a, b) >= 0.8,
    ),
  );
  return hit ? "match" : "mismatch";
}

// ---------------------------------------------------------------------------
// 版本互斥
// ---------------------------------------------------------------------------

/** 伴奏/无人声版本关键词，单独导出供候选过滤 */
const INSTRUMENTAL_KEYWORDS = ["伴奏", "instrumental", "inst", "off vocal", "karaoke", "纯音乐"];

/** 每组同义词代表一种「非原版」版本；本地与候选在任一组上不一致即算一次错版本 */
const VERSION_GROUPS: string[][] = [
  ["live", "现场", "演唱会", "concert"],
  ["remix", "混音"],
  ["dj"],
  ["cover", "翻唱", "翻自"],
  ["acoustic", "不插电"],
  INSTRUMENTAL_KEYWORDS,
  ["demo"],
  ["piano", "钢琴版"],
  ["radio edit"],
  ["extended"],
  ["tv size", "tv ver", "tv版"],
  ["sped up", "加速版"],
  ["slowed", "慢速版", "降速版"],
];

const isLatin = (kw: string) => /^[a-z ]+$/.test(kw);

/** 拉丁词按词边界匹配，避免 `dj` 命中 `djent` 这类误报；中文直接包含 */
function hasKeyword(text: string, kw: string) {
  if (!isLatin(kw)) return text.includes(kw);
  return new RegExp(`(^|[^a-z])${kw}([^a-z]|$)`).test(text);
}

/** 文本中出现的版本组下标集合 */
export function detectVersions(texts: (string | undefined)[]): Set<number> {
  const text = fold(texts.filter(Boolean).join(" "));
  const found = new Set<number>();
  VERSION_GROUPS.forEach((group, i) => {
    if (group.some(kw => hasKeyword(text, kw))) found.add(i);
  });
  return found;
}

/** 候选名是否为伴奏/无人声版本（这类候选没有可用歌词，直接排除） */
export function isInstrumental(name?: string): boolean {
  if (!name) return false;
  const text = fold(name);
  return INSTRUMENTAL_KEYWORDS.some(kw => hasKeyword(text, kw));
}

// ---------------------------------------------------------------------------
// 打分与分级
// ---------------------------------------------------------------------------

/** 歌名相似度硬门槛：低于此值不是同一首歌 */
const TITLE_GATE = 0.6;
/** 高置信要求歌名几乎一致 */
const TITLE_HIGH = 0.9;
/** 歌手未知时，时长差在此以内才能算高置信（秒） */
const UNKNOWN_ARTIST_MAX_DIFF = 2;
/** 总分下限，低于此值直接丢弃 */
const MIN_SCORE = 40;
/**
 * 放宽时长上限（秒）：歌名+歌手都对上时，超出容差但不超过此值的候选仍保留为低置信。
 * 针对 B 站等来源带片头片尾、比原版长 10~20s 的文件；采用后需用偏移微调对齐。
 */
export const RELAXED_MAX_DIFF_SEC = 30;

const ARTIST_POINTS: Record<ArtistMatch, number> = { match: 30, unknown: 10, mismatch: -20 };
const VERSION_PENALTY = 25;

/**
 * 对单个候选按某种解读打分。返回 null 表示硬性不合格（歌名不像 / 时长超差 / 总分过低）。
 *
 * 分数 = 歌名×50 + 歌手(30 / 未知10 / 不符-20) + 时长(≤20，按差线性) + 专辑相同 5 − 错版本×25
 *
 * 时长：差 ≤ 容差正常计分；超出容差时，仅当歌名 ≥0.9 且歌手匹配、差 ≤30s 才保留，时长分为 0、强制低置信。
 *
 * 高置信（自动写入）需同时满足：歌名 ≥0.9、无错版本、歌手不冲突、时长在容差内，且
 * - 歌手匹配，或
 * - 歌手未知但本地有时长且差 ≤2s。
 * 本地无时长时必须歌名+歌手都匹配才可能高置信。
 */
export function scoreCandidate(
  query: MatchQuery,
  local: LocalSongInfo,
  candidate: LyricCandidate,
  toleranceSec: number,
): ScoredCandidate | null {
  const titleSim = Math.max(0, ...candidate.titles.map(t => titleSimilarity(query.title, t)));
  if (titleSim < TITLE_GATE) return null;

  const artist = matchArtist(query.artist, candidate.artists);

  const hasLocalDuration = typeof local.durationSec === "number" && Number.isFinite(local.durationSec);
  let durationDiff: number | undefined;
  let relaxed = false;
  if (hasLocalDuration) {
    if (typeof candidate.durationSec !== "number" || !Number.isFinite(candidate.durationSec)) return null;
    durationDiff = Math.abs(candidate.durationSec - local.durationSec!);
    if (durationDiff > toleranceSec) {
      const sameSong = titleSim >= TITLE_HIGH && artist === "match";
      if (!sameSong || durationDiff > RELAXED_MAX_DIFF_SEC) return null;
      relaxed = true;
    }
  }

  const localVersions = detectVersions([query.title, local.album]);
  const candVersions = detectVersions([...candidate.titles.slice(0, 1), candidate.album]);
  let versionMismatch = 0;
  for (const v of new Set([...localVersions, ...candVersions])) {
    if (localVersions.has(v) !== candVersions.has(v)) versionMismatch += 1;
  }

  const durationPoints =
    durationDiff === undefined || relaxed ? 0 : 20 * (toleranceSec > 0 ? 1 - durationDiff / toleranceSec : 1);
  const albumPoints =
    local.album && candidate.album && normalizeForCompare(local.album) === normalizeForCompare(candidate.album) ? 5 : 0;
  const score =
    titleSim * 50 + ARTIST_POINTS[artist] + durationPoints + albumPoints - versionMismatch * VERSION_PENALTY;
  if (score < MIN_SCORE) return null;

  const strongIdentity =
    artist === "match" ||
    (artist === "unknown" && durationDiff !== undefined && durationDiff <= UNKNOWN_ARTIST_MAX_DIFF);
  const confidence: Confidence =
    !relaxed && titleSim >= TITLE_HIGH && versionMismatch === 0 && strongIdentity ? "high" : "low";

  return { candidate, score, confidence, titleSim, artist, durationDiff, versionMismatch };
}

/**
 * 所有候选在所有解读下取最高分，排序：高置信优先 → 分数降序 → 时长差升序 → 原始顺序。
 * 同一候选只保留其最佳解读。
 */
export function rankCandidates(
  queries: MatchQuery[],
  local: LocalSongInfo,
  candidates: LyricCandidate[],
  toleranceSec: number,
): ScoredCandidate[] {
  const ranked: ScoredCandidate[] = [];
  for (const candidate of candidates) {
    let best: ScoredCandidate | null = null;
    for (const q of queries) {
      const s = scoreCandidate(q, local, candidate, toleranceSec);
      if (s && (!best || s.score > best.score)) best = s;
    }
    if (best) ranked.push(best);
  }

  // Array#sort 稳定：前几项都相同时保留原始顺序
  const confRank = (c: Confidence) => (c === "high" ? 0 : 1);
  return ranked.sort(
    (a, b) =>
      confRank(a.confidence) - confRank(b.confidence) ||
      b.score - a.score ||
      (a.durationDiff ?? Infinity) - (b.durationDiff ?? Infinity),
  );
}

// ---------------------------------------------------------------------------
// 候选转换
// ---------------------------------------------------------------------------

/** LrcLib 结果 → 候选；剔除伴奏、无 id、无带时轴歌词的 */
export function fromLrclib(items: (SearchSongByLrclibResponse | null | undefined)[]): LyricCandidate[] {
  return items.flatMap(item => {
    if (!item || typeof item.id !== "number") return [];
    const synced = item.syncedLyrics?.trim();
    const name = item.trackName || item.name || "";
    if (!synced || item.instrumental === true || isInstrumental(name)) return [];
    return [
      {
        source: "lrclib" as const,
        id: item.id,
        titles: [name],
        artists: item.artistName ? [item.artistName] : [],
        album: item.albumName || undefined,
        durationSec: item.duration,
        lyric: synced,
      },
    ];
  });
}

/** 网易结果 → 候选（毫秒换秒）；剔除伴奏与无 id 的 */
export function fromNetease(songs: NeteaseSong[] | undefined): LyricCandidate[] {
  return (songs ?? []).flatMap(s => {
    if (typeof s.id !== "number" || isInstrumental(s.name)) return [];
    return [
      {
        source: "netease" as const,
        id: s.id,
        titles: [s.name ?? "", ...(s.alias ?? []), ...(s.transNames ?? [])].filter(Boolean),
        artists: (s.artists ?? []).map(a => a.name ?? "").filter(Boolean),
        album: s.album?.name || undefined,
        durationSec: s.duration ? s.duration / 1000 : undefined,
      },
    ];
  });
}

/** LrcLib 与网易可能返回同一首，按「来源+id」去重 */
export function dedupeCandidates(list: LyricCandidate[]): LyricCandidate[] {
  const seen = new Set<string>();
  return list.filter(c => {
    const key = `${c.source}:${c.id}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// ---------------------------------------------------------------------------
// 时间轴校验
// ---------------------------------------------------------------------------

/** 有效歌词行数下限（排除「纯音乐，请欣赏」之类占位歌词） */
const MIN_LYRIC_LINES = 3;
/** 首句时间上限（毫秒），超过视为轴错位 */
const MAX_FIRST_LINE_MS = 120_000;

/**
 * 写入前校验时间轴：至少 3 行；本地有时长时，末行不超过本地时长（留容差余量），首行不晚于 2 分钟且不过半。
 */
export function validateLyricTiming(lyric: string, localDurationSec: number | undefined, toleranceSec: number) {
  const lines = parseLrc(lyric);
  if (lines.length < MIN_LYRIC_LINES) return false;
  if (typeof localDurationSec !== "number" || !Number.isFinite(localDurationSec)) return true;

  const durationMs = localDurationSec * 1000;
  const graceMs = Math.max(3000, toleranceSec * 1000);
  const first = lines[0].time;
  const last = lines[lines.length - 1].time;
  return last <= durationMs + graceMs && first <= Math.min(MAX_FIRST_LINE_MS, durationMs * 0.5);
}

/** 结果弹窗里展示的候选说明（时长差单独成列，不在此处） */
export function describeCandidate(s: ScoredCandidate): string {
  const c = s.candidate;
  const name = [c.titles[0], c.artists.join("/")].filter(Boolean).join(" - ");
  const source = c.source === "lrclib" ? "LrcLib" : "网易云";
  return `${name} · ${source}`;
}
