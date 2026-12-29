import { describe, expect, test } from "vitest";

import {
  createTranslationLookup,
  estimateSungDuration,
  findActiveLyricIndex,
  getLyricSweep,
  parseLrc,
  pickNeteaseLyrics,
  stripWordTags,
  yrcToLrc,
} from "@/common/utils/lyrics";
import { defaultShortcutSettings, mergeShortcutSettings } from "@shared/settings/shortcut-settings";

describe("parseLrc", () => {
  test("空输入返回空数组", () => {
    expect(parseLrc(null)).toEqual([]);
    expect(parseLrc("")).toEqual([]);
  });

  test("解析时间标签并按时间排序，丢弃无文本行", () => {
    const raw = "[00:05.50]second\n[00:01]first\n[00:03.123]\n[ti:title]";
    expect(parseLrc(raw)).toEqual([
      { time: 1000, text: "first" },
      { time: 5500, text: "second" },
    ]);
  });

  test("一行多个时间标签展开为多行", () => {
    expect(parseLrc("[00:01.00][00:10.00]chorus")).toEqual([
      { time: 1000, text: "chorus" },
      { time: 10000, text: "chorus" },
    ]);
  });

  test("毫秒位不足三位时补零", () => {
    expect(parseLrc("[01:02.5]x")).toEqual([{ time: 62500, text: "x" }]);
  });

  test("[offset:] 正值整体提前，负值整体推后，不低于 0", () => {
    expect(parseLrc("[offset:500]\n[00:02.00]a\n[00:00.20]b")).toEqual([
      { time: 0, text: "b" },
      { time: 1500, text: "a" },
    ]);
    expect(parseLrc("[offset:-300]\n[00:01.00]a")).toEqual([{ time: 1300, text: "a" }]);
  });
});

describe("findActiveLyricIndex", () => {
  const lyrics = [
    { time: 1000, text: "a" },
    { time: 3000, text: "b" },
    { time: 6000, text: "c" },
  ];

  test("无歌词返回 -1", () => {
    expect(findActiveLyricIndex([], 1000)).toBe(-1);
  });

  test("早于第一句返回 0", () => {
    expect(findActiveLyricIndex(lyrics, 0)).toBe(0);
  });

  test("返回最后一个已开始的行", () => {
    expect(findActiveLyricIndex(lyrics, 1000)).toBe(0);
    expect(findActiveLyricIndex(lyrics, 2999)).toBe(0);
    expect(findActiveLyricIndex(lyrics, 3000)).toBe(1);
    expect(findActiveLyricIndex(lyrics, 99999)).toBe(2);
  });
});

describe("parseLrc 逐字标签", () => {
  test("解析 Enhanced LRC，末尾标签作为最后一个字的结束", () => {
    const [line] = parseLrc("[00:01.00]<00:01.00>你<00:01.50>好 <00:02.00>world<00:03.00>");
    expect(line.text).toBe("你好 world");
    expect(line.words).toEqual([
      { time: 1000, duration: 500, text: "你" },
      { time: 1500, duration: 500, text: "好 " },
      { time: 2000, duration: 1000, text: "world" },
    ]);
  });

  test("首个逐字标签前的文字从行时间开始", () => {
    const [line] = parseLrc("[00:01.00]a<00:01.40>b<00:02.00>");
    expect(line.words).toEqual([
      { time: 1000, duration: 400, text: "a" },
      { time: 1400, duration: 600, text: "b" },
    ]);
  });

  test("字间空标签作为前一个字的结束", () => {
    const [line] = parseLrc("[00:01.00]<00:01.00>a<00:01.20><00:02.00>b<00:02.50>");
    expect(line.words?.[0]).toEqual({ time: 1000, duration: 200, text: "a" });
    expect(line.words?.[1]).toEqual({ time: 2000, duration: 500, text: "b" });
  });

  test("缺少结束标签时以下一句为界且不超过固定时长", () => {
    const lines = parseLrc("[00:01.00]<00:01.00>a<00:01.20>b\n[00:01.50]c");
    expect(lines[0].words?.[1]).toEqual({ time: 1200, duration: 300, text: "b" });
    const last = parseLrc("[00:01.00]<00:01.00>a");
    expect(last[0].words?.[0].duration).toBe(1000);
  });

  test("多个行时间标签与 offset 同步平移逐字时间", () => {
    const lines = parseLrc("[offset:500]\n[00:01.00][00:11.00]<00:01.00>a<00:02.00>");
    expect(lines.map(l => l.words?.[0])).toEqual([
      { time: 500, duration: 1000, text: "a" },
      { time: 10500, duration: 1000, text: "a" },
    ]);
  });

  test("普通 LRC 不带 words", () => {
    expect(parseLrc("[00:01.00]a")[0]).toEqual({ time: 1000, text: "a" });
  });
});

describe("stripWordTags", () => {
  test("去掉逐字标签保留行时间", () => {
    expect(stripWordTags("[00:01.00]<00:01.00>a<00:01.50>b<00:02.00>")).toBe("[00:01.00]ab");
  });
});

describe("yrcToLrc", () => {
  test("转换逐字歌词并忽略元信息行", () => {
    const yrc = [
      '{"t":0,"c":[{"tx":"作词: "},{"tx":"某人"}]}',
      "[16210,1500](16210,670,0)还(16880,410,0)没 (17800,300,0)(Yeah)",
    ].join("\n");
    expect(yrcToLrc(yrc)).toBe("[00:16.21]<00:16.21>还<00:16.88>没 <00:17.29><00:17.80>(Yeah)<00:18.10>");
  });

  test("转换结果可被 parseLrc 还原", () => {
    const [line] = parseLrc(yrcToLrc("[1000,1000](1000,300,0)a(1300,700,0)b"));
    expect(line).toEqual({
      time: 1000,
      text: "ab",
      words: [
        { time: 1000, duration: 300, text: "a" },
        { time: 1300, duration: 700, text: "b" },
      ],
    });
  });

  test("空输入返回空字符串", () => {
    expect(yrcToLrc(undefined)).toBe("");
    expect(yrcToLrc("{}")).toBe("");
  });
});

describe("pickNeteaseLyrics", () => {
  test("有 yrc 时优先使用，并优先取 ytlrc 翻译", () => {
    const picked = pickNeteaseLyrics({
      lrc: { lyric: "[00:01.00]a" },
      tlyric: { lyric: "[00:01.00]甲" },
      yrc: { lyric: "[1000,500](1000,500,0)a" },
      ytlrc: { lyric: "[00:01.00]乙" },
    });
    expect(picked).toEqual({ lyrics: "[00:01.00]<00:01.00>a<00:01.50>", tLyrics: "[00:01.00]乙" });
  });

  test("无 yrc 时回退 lrc 与 tlyric", () => {
    expect(pickNeteaseLyrics({ lrc: { lyric: " [00:01.00]a " }, tlyric: { lyric: "[00:01.00]甲" } })).toEqual({
      lyrics: "[00:01.00]a",
      tLyrics: "[00:01.00]甲",
    });
    expect(pickNeteaseLyrics(undefined)).toEqual({ lyrics: "", tLyrics: "" });
  });
});

describe("estimateSungDuration", () => {
  test("按字数估算并有下限", () => {
    expect(estimateSungDuration("a")).toBe(1500);
    expect(estimateSungDuration("一二三四五六七八九十")).toBe(800 + 10 * 380);
    expect(estimateSungDuration("hello world")).toBeCloseTo(800 + 2 * 1.2 * 380);
  });
});

describe("getLyricSweep", () => {
  const lyrics = [
    { time: 1000, text: "a" },
    { time: 2000, text: "b" },
  ];

  test("按到下一句的时间差计算进度并钳制到 [0, 1]", () => {
    expect(getLyricSweep(lyrics, 0, 500)).toEqual({ wordIndex: -1, progress: 0 });
    expect(getLyricSweep(lyrics, 0, 1500).progress).toBe(0.5);
    expect(getLyricSweep(lyrics, 0, 5000).progress).toBe(1);
  });

  test("间奏较长时按估算演唱时长扫描，不随间奏拉长", () => {
    const withGap = [
      { time: 0, text: "一二三四五" },
      { time: 20000, text: "b" },
    ];
    const sung = estimateSungDuration("一二三四五");
    expect(getLyricSweep(withGap, 0, sung / 2).progress).toBeCloseTo(0.5);
    expect(getLyricSweep(withGap, 0, sung).progress).toBe(1);
  });

  test("最后一句以歌曲时长结束", () => {
    expect(getLyricSweep(lyrics, 1, 2500, 3000).progress).toBe(0.5);
  });

  test("最后一句缺少时长时使用估算时长", () => {
    expect(getLyricSweep(lyrics, 1, 2750).progress).toBe(0.5);
  });

  test("下标越界返回 0", () => {
    expect(getLyricSweep(lyrics, 5, 1000)).toEqual({ wordIndex: -1, progress: 0 });
  });

  test("同一时间的相邻行视为已完成", () => {
    const same = [
      { time: 1000, text: "a" },
      { time: 1000, text: "b" },
    ];
    expect(getLyricSweep(same, 0, 1000).progress).toBe(1);
  });

  test("逐字歌词定位到正在唱的字，字间停顿停在上一个字末尾", () => {
    const words = [
      {
        time: 1000,
        text: "ab",
        words: [
          { time: 1000, duration: 400, text: "a" },
          { time: 2000, duration: 1000, text: "b" },
        ],
      },
    ];
    expect(getLyricSweep(words, 0, 1200)).toEqual({ wordIndex: 0, progress: 0.5 });
    expect(getLyricSweep(words, 0, 1700)).toEqual({ wordIndex: 0, progress: 1 });
    expect(getLyricSweep(words, 0, 2500)).toEqual({ wordIndex: 1, progress: 0.5 });
    expect(getLyricSweep(words, 0, 9000)).toEqual({ wordIndex: 1, progress: 1 });
    expect(getLyricSweep(words, 0, 900)).toEqual({ wordIndex: 0, progress: 0 });
  });
});

describe("createTranslationLookup", () => {
  test("精确匹配优先，否则取容差内最近的一句", () => {
    const find = createTranslationLookup([
      { time: 1000, text: "你好" },
      { time: 5000, text: "再见" },
    ]);
    expect(find(1000)).toBe("你好");
    expect(find(1300)).toBe("你好");
    expect(find(4700)).toBe("再见");
    expect(find(3000)).toBeUndefined();
    expect(createTranslationLookup([])(1000)).toBeUndefined();
  });
});

describe("mergeShortcutSettings", () => {
  test("无保存配置时返回默认配置", () => {
    expect(mergeShortcutSettings(undefined)).toEqual(defaultShortcutSettings);
  });

  test("保留用户设置并补齐缺失命令", () => {
    const stored: ShortcutSettings = {
      enableGlobalShortcuts: false,
      shortcuts: [{ id: "togglePlay", name: "播放/暂停", shortcut: "Space" }],
      globalShortcuts: [],
    };
    const merged = mergeShortcutSettings(stored);

    expect(merged.enableGlobalShortcuts).toBe(false);
    expect(merged.shortcuts[0]).toEqual(stored.shortcuts[0]);
    expect(merged.shortcuts.map(s => s.id)).toContain("toggleDesktopLyrics");
    expect(merged.shortcuts.filter(s => s.id === "togglePlay")).toHaveLength(1);
    expect(merged.globalShortcuts.map(s => s.id)).toEqual(defaultShortcutSettings.globalShortcuts.map(s => s.id));
  });
});
