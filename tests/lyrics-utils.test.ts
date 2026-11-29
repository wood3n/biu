import { describe, expect, test } from "vitest";

import { buildTranslationMap, findActiveLyricIndex, getLyricLineProgress, parseLrc } from "@/common/utils/lyrics";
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

describe("getLyricLineProgress", () => {
  const lyrics = [
    { time: 1000, text: "a" },
    { time: 3000, text: "b" },
  ];

  test("按到下一句的时间差计算进度并钳制到 [0, 1]", () => {
    expect(getLyricLineProgress(lyrics, 0, 500)).toBe(0);
    expect(getLyricLineProgress(lyrics, 0, 2000)).toBe(0.5);
    expect(getLyricLineProgress(lyrics, 0, 5000)).toBe(1);
  });

  test("最后一句以歌曲时长结束", () => {
    expect(getLyricLineProgress(lyrics, 1, 4000, 5000)).toBe(0.5);
  });

  test("最后一句缺少时长时使用固定时长", () => {
    expect(getLyricLineProgress(lyrics, 1, 5500)).toBe(0.5);
  });

  test("下标越界返回 0", () => {
    expect(getLyricLineProgress(lyrics, 5, 1000)).toBe(0);
  });

  test("同一时间的相邻行视为已完成", () => {
    const same = [
      { time: 1000, text: "a" },
      { time: 1000, text: "b" },
    ];
    expect(getLyricLineProgress(same, 0, 1000)).toBe(1);
  });
});

describe("buildTranslationMap", () => {
  test("按时间索引翻译", () => {
    const map = buildTranslationMap([{ time: 1000, text: "你好" }]);
    expect(map.get(1000)).toBe("你好");
    expect(map.get(2000)).toBeUndefined();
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
