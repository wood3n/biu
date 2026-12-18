import { useCallback, useRef, useState } from "react";

import { addToast } from "@heroui/react";
import PQueue from "p-queue";

import { pickNeteaseLyrics } from "@/common/utils/lyrics";

import type { BatchResultItem, BatchResultStatus } from "./batch-result";

import {
  buildKeyword,
  buildQueries,
  dedupeCandidates,
  firstArtist,
  describeCandidate,
  fromLrclib,
  fromNetease,
  rankCandidates,
  validateLyricTiming,
  type LocalSongInfo,
  type LyricCandidate,
  type MatchQuery,
  type ScoredCandidate,
} from "./lyrics-match";

/** 单首匹配结果状态；pending = 找到低置信候选，未写入，等用户确认 */
export type MatchStatus = Exclude<BatchResultStatus, "deleted" | "delete-failed">;

interface BatchProgress {
  running: boolean;
  done: number;
  total: number;
}

/** 匹配选项：时长容忍阈值（秒）+ 是否覆盖已有歌词 */
export interface MatchOptions {
  toleranceSec: number;
  overwrite: boolean;
}

interface MatchOutcome {
  status: MatchStatus;
  message?: string;
  /** 候选与本地的时长差（秒），本地无时长时缺失 */
  durationDiff?: number;
  /** pending 时待确认的候选歌词 */
  lyric?: string;
}

const CONCURRENCY = 3;
const SEARCH_LIMIT = 10;
/** 每首最多尝试几个候选做歌词拉取与轴校验 */
const MAX_TRIES = 3;

/** 网络失败不影响另一源，统一吞掉返回空 */
async function safe<T>(task: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return (await task()) ?? fallback;
  } catch {
    return fallback;
  }
}

/**
 * LrcLib 候选：有完整标签时先精确查；再按歌名+歌手搜，搜不到退回关键词；
 * 仍无可用候选时只按歌名（track_name）搜——LrcLib 多存繁体歌手名（林俊傑），
 * 简体关键词全文搜会落空，由打分里的繁简近似与时长挑出正确条目。
 */
async function searchLrclib(song: LocalMusicItem, queries: MatchQuery[], keyword: string) {
  const tagged = queries.length === 1 && song.artist ? queries[0] : undefined;
  const taggedArtist = firstArtist(tagged?.artist);

  // 精确查询与歌名+歌手搜索互不依赖，并行发出
  const [exact, taggedList] = await Promise.all([
    tagged?.artist && song.album && song.duration
      ? safe(
          () =>
            window.electron.getLrclibLyricsExact({
              track_name: tagged.title,
              artist_name: tagged.artist!,
              album_name: song.album!,
              duration: song.duration!,
            }),
          null,
        )
      : null,
    tagged && taggedArtist
      ? safe(() => window.electron.searchLrclibLyrics({ track_name: tagged.title, artist_name: taggedArtist }), [])
      : [],
  ]);

  let list: SearchSongByLrclibResponse[] = taggedList;
  if (!list.length) {
    list = await safe(() => window.electron.searchLrclibLyrics({ q: keyword }), []);
  }

  let candidates = fromLrclib([exact, ...list]);
  if (!candidates.length) {
    const titles = [...new Set(queries.map(q => q.title))];
    const byTitle = await Promise.all(
      titles.map(title => safe(() => window.electron.searchLrclibLyrics({ track_name: title }), [])),
    );
    candidates = fromLrclib(byTitle.flat());
  }
  return candidates;
}

async function searchNetease(keyword: string) {
  const res = await safe(
    () => window.electron.searchNeteaseSongs({ s: keyword, type: 1, limit: SEARCH_LIMIT, offset: 0 }),
    undefined,
  );
  return fromNetease(res?.result?.songs);
}

/** 网易歌词原文（LrcLib 候选已自带） */
async function loadLyric(scored: ScoredCandidate): Promise<string> {
  const c = scored.candidate;
  if (c.lyric) return c.lyric;
  const res = await safe(() => window.electron.getNeteaseLyrics({ id: c.id }), undefined);
  return pickNeteaseLyrics(res).lyrics;
}

/** 按排名依次拉歌词并做轴校验，返回第一个通过的 */
async function firstValid(ranked: ScoredCandidate[], song: LocalMusicItem, toleranceSec: number) {
  for (const scored of ranked.slice(0, MAX_TRIES)) {
    const lyric = await loadLyric(scored);
    if (lyric && validateLyricTiming(lyric, song.duration, toleranceSec)) return { scored, lyric };
  }
  return null;
}

/**
 * 单首匹配：
 * 1. 非覆盖模式下已有歌词跳过；
 * 2. 先查 LrcLib，若已有高置信且轴校验通过的候选直接用；否则再查网易，两源合并统一打分；
 * 3. 高置信写入文件；只有低置信则标记 pending 交给用户确认，不写入。
 */
async function matchOne(
  song: LocalMusicItem,
  queries: MatchQuery[],
  keyword: string,
  opts: MatchOptions,
): Promise<MatchOutcome> {
  if (!opts.overwrite) {
    const existing = await window.electron.readLocalLyrics(song.path);
    if (existing && existing.trim()) return { status: "skipped" };
  }

  if (!keyword) return { status: "miss" };

  const local: LocalSongInfo = { durationSec: song.duration, album: song.album };
  const rank = (list: LyricCandidate[]) => rankCandidates(queries, local, list, opts.toleranceSec);

  const lrclib = await searchLrclib(song, queries, keyword);
  let hit = await firstValid(
    rank(lrclib).filter(s => s.confidence === "high"),
    song,
    opts.toleranceSec,
  );

  if (!hit) {
    const all = rank(dedupeCandidates([...lrclib, ...(await searchNetease(keyword))]));
    hit =
      (await firstValid(
        all.filter(s => s.confidence === "high"),
        song,
        opts.toleranceSec,
      )) ??
      (await firstValid(
        all.filter(s => s.confidence === "low"),
        song,
        opts.toleranceSec,
      ));
  }

  if (!hit) return { status: "miss" };

  const message = describeCandidate(hit.scored.candidate);
  const { durationDiff } = hit.scored;
  if (hit.scored.confidence === "low") return { status: "pending", message, durationDiff, lyric: hit.lyric };

  const ok = await window.electron.writeLocalLyrics(song.path, hit.lyric);
  return ok ? { status: "matched", message, durationDiff } : { status: "failed" };
}

/**
 * 批量自动匹配歌词 hook。
 * 并发匹配传入歌曲；高置信写回文件，低置信留待确认。
 */
export function useBatchMatchLyrics() {
  const [progress, setProgress] = useState<BatchProgress>({ running: false, done: 0, total: 0 });
  const queueRef = useRef<PQueue | null>(null);

  const start = useCallback(async (songs: LocalMusicItem[], opts: MatchOptions): Promise<BatchResultItem[]> => {
    if (!songs.length || queueRef.current) return [];

    const counts: Record<MatchStatus, number> = { matched: 0, pending: 0, skipped: 0, miss: 0, failed: 0 };
    const results: BatchResultItem[] = [];
    const total = songs.length;
    let done = 0;
    setProgress({ running: true, done: 0, total });

    const queue = new PQueue({ concurrency: CONCURRENCY });
    queueRef.current = queue;

    await Promise.all(
      songs.map(song =>
        queue.add(async () => {
          const queries = buildQueries(song);
          const keyword = buildKeyword(queries);
          let outcome: MatchOutcome = { status: "failed" };
          try {
            outcome = await matchOne(song, queries, keyword, opts);
          } catch {
            outcome = { status: "failed" };
          } finally {
            counts[outcome.status] += 1;
            results.push({
              id: song.id,
              title: song.title,
              status: outcome.status,
              message: outcome.message,
              durationDiff: outcome.durationDiff,
              path: song.path,
              keyword: keyword || song.title,
              lyric: outcome.lyric,
            });
            done += 1;
            setProgress({ running: true, done, total });
          }
        }),
      ),
    );

    queueRef.current = null;
    setProgress({ running: false, done, total });

    addToast({
      title: "歌词匹配完成",
      description: `已匹配 ${counts.matched} · 待确认 ${counts.pending} · 跳过 ${counts.skipped}（已有歌词）· 未命中 ${counts.miss} · 失败 ${counts.failed}`,
      color: counts.matched > 0 ? "success" : "default",
    });

    return results;
  }, []);

  return { progress, start };
}
