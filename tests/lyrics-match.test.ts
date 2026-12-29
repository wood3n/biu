import { describe, expect, test } from "vitest";

import {
  buildKeyword,
  buildQueries,
  cleanTitle,
  detectVersions,
  firstArtist,
  fromLrclib,
  fromNetease,
  matchArtist,
  rankCandidates,
  scoreCandidate,
  titleSimilarity,
  validateLyricTiming,
  type LyricCandidate,
} from "@/pages/local-music/lyrics-match";

const TOL = 3;

const cand = (over: Partial<LyricCandidate> = {}): LyricCandidate => ({
  source: "netease",
  id: 1,
  titles: ["晴天"],
  artists: ["周杰伦"],
  durationSec: 269,
  ...over,
});

const lrc = (times: number[]) =>
  times
    .map((t, i) => `[${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}.00]line${i}`)
    .join("\n");

describe("cleanTitle / buildQueries", () => {
  test("去掉杂质括号与音轨号，保留版本括号", () => {
    expect(cleanTitle("01. 晴天 [MV] (320k)")).toBe("晴天");
    expect(cleanTitle("晴天【无损音质】(Live)")).toBe("晴天 (Live)");
    expect(cleanTitle("《晴天》")).toBe("晴天");
  });

  test("有歌手标签：直接用", () => {
    expect(buildQueries({ title: "晴天", artist: "周杰伦", path: "D:/m/x.mp3" })).toEqual([
      { title: "晴天", artist: "周杰伦" },
    ]);
  });

  test("无标签文件名「歌手 - 歌名」：两种顺序都给", () => {
    expect(buildQueries({ title: "周杰伦 - 晴天 [MV]", path: String.raw`D:\m\周杰伦 - 晴天 [MV].mp3` })).toEqual([
      { title: "晴天", artist: "周杰伦" },
      { title: "周杰伦", artist: "晴天" },
    ]);
  });

  test("有歌手标签但歌名来自文件名：去掉歌手那一半", () => {
    expect(buildQueries({ title: "晴天 - 周杰伦", artist: "周杰伦", path: "D:/m/晴天 - 周杰伦.flac" })).toEqual([
      { title: "晴天", artist: "周杰伦" },
    ]);
  });

  test("文件名 `_` 分隔多歌手：拆分比对，搜索词只带第一个歌手", () => {
    const queries = buildQueries({ title: "画沙 - 袁咏琳 _ 周杰伦", path: "D:/m/画沙 - 袁咏琳 _ 周杰伦.m4a" });
    expect(queries[1]).toEqual({ title: "画沙", artist: "袁咏琳 _ 周杰伦" });
    expect(matchArtist(queries[1].artist, ["周杰倫"])).toBe("match");
    expect(buildKeyword(queries)).toBe("袁咏琳 画沙");
    expect(firstArtist("周杰伦/费玉清")).toBe("周杰伦");
    expect(firstArtist(undefined)).toBeUndefined();
  });

  test("不拆无空格连字符，标签歌名不拆", () => {
    expect(buildQueries({ title: "Re-Born", path: "D:/m/Re-Born.mp3" })).toEqual([{ title: "Re-Born" }]);
    expect(buildQueries({ title: "A - B", path: "D:/m/track.mp3" })).toEqual([{ title: "A - B" }]);
  });
});

describe("相似度", () => {
  test("歌名：全半角/大小写/标点/括号内容不影响", () => {
    expect(titleSimilarity("Ｈｅｌｌｏ， World!", "hello world")).toBe(1);
    expect(titleSimilarity("晴天 (Live)", "晴天")).toBe(1);
    expect(titleSimilarity("晴天", "晴天娃娃")).toBeLessThan(0.9);
    expect(titleSimilarity("晴天", "七里香")).toBeLessThan(0.6);
  });

  test("歌手：多歌手拆分、缺失为 unknown", () => {
    expect(matchArtist("周杰伦/费玉清", ["费玉清"])).toBe("match");
    expect(matchArtist("Taylor Swift feat. Ed Sheeran", ["Ed Sheeran"])).toBe("match");
    expect(matchArtist("周杰伦", ["周杰倫"])).toBe("match");
    expect(matchArtist("王菲", ["王非"])).toBe("mismatch");
    expect(matchArtist("周杰伦", ["林俊杰"])).toBe("mismatch");
    expect(matchArtist(undefined, ["林俊杰"])).toBe("unknown");
    expect(matchArtist("周杰伦", [])).toBe("unknown");
  });

  test("版本识别：拉丁词按词边界", () => {
    expect(detectVersions(["晴天 (Live)"]).size).toBe(1);
    expect(detectVersions(["Djent Song"]).size).toBe(0);
    expect(detectVersions(["晴天"]).size).toBe(0);
  });
});

describe("scoreCandidate", () => {
  const q = { title: "晴天", artist: "周杰伦" };

  test("歌名+歌手+时长都对：高置信", () => {
    expect(scoreCandidate(q, { durationSec: 270 }, cand(), TOL)?.confidence).toBe("high");
  });

  test("超出容差但歌名+歌手都对、差 ≤30s：保留为低置信，时长分为 0", () => {
    const s = scoreCandidate(q, { durationSec: 289 }, cand(), TOL); // 差 20s，类似 B 站片头片尾
    expect(s?.confidence).toBe("low");
    expect(s?.durationDiff).toBe(20);
    // 版本不一致也保留（低置信），交给用户判断
    expect(scoreCandidate(q, { durationSec: 273 }, cand({ titles: ["晴天 (Live)"] }), TOL)?.confidence).toBe("low");
  });

  test("时长超差 / 歌名不像：丢弃", () => {
    expect(scoreCandidate(q, { durationSec: 300 }, cand(), TOL)).toBeNull(); // 差 31s > 30s
    expect(scoreCandidate(q, { durationSec: 280 }, cand({ artists: ["林俊杰"] }), TOL)).toBeNull(); // 超容差且歌手不符
    expect(scoreCandidate({ title: "晴天" }, { durationSec: 280 }, cand(), TOL)).toBeNull(); // 超容差且歌手未知
    expect(scoreCandidate(q, { durationSec: 270 }, cand({ titles: ["七里香"] }), TOL)).toBeNull();
    expect(scoreCandidate(q, { durationSec: 270 }, cand({ durationSec: undefined }), TOL)).toBeNull();
  });

  test("歌手不符：降为低置信，不硬拒", () => {
    const s = scoreCandidate(q, { durationSec: 270 }, cand({ artists: ["Jay Chou"] }), TOL);
    expect(s?.confidence).toBe("low");
  });

  test("版本不一致：低置信或丢弃", () => {
    const s = scoreCandidate(q, { durationSec: 270 }, cand({ titles: ["晴天 (Live)"] }), TOL);
    expect(s?.confidence ?? "low").toBe("low");
  });

  test("本地无时长：必须歌名+歌手都匹配才高置信", () => {
    expect(scoreCandidate(q, {}, cand(), TOL)?.confidence).toBe("high");
    expect(scoreCandidate({ title: "晴天" }, {}, cand(), TOL)?.confidence ?? "low").toBe("low");
  });

  test("歌手未知：时长差 ≤2s 才高置信", () => {
    expect(scoreCandidate({ title: "晴天" }, { durationSec: 270 }, cand(), TOL)?.confidence).toBe("high");
    expect(scoreCandidate({ title: "晴天" }, { durationSec: 266.5 }, cand(), TOL)?.confidence).toBe("low");
  });
});

describe("rankCandidates", () => {
  test("高置信优先，不再固定 LrcLib 优先", () => {
    const wrong = cand({ source: "lrclib", id: 1, artists: ["某翻唱"], lyric: "x" });
    const right = cand({ source: "netease", id: 2 });
    const ranked = rankCandidates([{ title: "晴天", artist: "周杰伦" }], { durationSec: 269 }, [wrong, right], TOL);
    expect(ranked[0].candidate.id).toBe(2);
    expect(ranked[0].confidence).toBe("high");
  });

  test("两种解读取最佳", () => {
    const ranked = rankCandidates(
      [
        { title: "周杰伦", artist: "晴天" },
        { title: "晴天", artist: "周杰伦" },
      ],
      { durationSec: 269 },
      [cand()],
      TOL,
    );
    expect(ranked[0].confidence).toBe("high");
  });
});

describe("候选转换", () => {
  test("LrcLib：剔除伴奏与无 synced 歌词", () => {
    const list = fromLrclib([
      { id: 1, trackName: "a", syncedLyrics: "[00:01.00]x" },
      { id: 2, trackName: "b", syncedLyrics: "" },
      { id: 3, trackName: "c (Instrumental)", syncedLyrics: "[00:01.00]x" },
      { id: 4, trackName: "d", instrumental: true, syncedLyrics: "[00:01.00]x" },
      null,
    ]);
    expect(list.map(c => c.id)).toEqual([1]);
  });

  test("网易：毫秒换秒，带别名，剔除伴奏", () => {
    const list = fromNetease([
      { id: 1, name: "晴天", alias: ["Sunny"], duration: 269_000, artists: [{ name: "周杰伦" }] },
      { id: 2, name: "晴天 (伴奏)", duration: 269_000 },
    ]);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ durationSec: 269, titles: ["晴天", "Sunny"], artists: ["周杰伦"] });
  });
});

describe("validateLyricTiming", () => {
  test("行数不足视为无效", () => {
    expect(validateLyricTiming("[00:00.00]纯音乐，请欣赏", 200, TOL)).toBe(false);
  });

  test("末行超出本地时长视为轴错", () => {
    expect(validateLyricTiming(lrc([10, 60, 190]), 200, TOL)).toBe(true);
    expect(validateLyricTiming(lrc([10, 60, 230]), 200, TOL)).toBe(false);
  });

  test("首行过晚视为轴错", () => {
    expect(validateLyricTiming(lrc([150, 160, 170]), 200, TOL)).toBe(false);
  });

  test("本地无时长只校验行数", () => {
    expect(validateLyricTiming(lrc([10, 60, 999]), undefined, TOL)).toBe(true);
  });
});
