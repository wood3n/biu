/** 歌词偏移上限（毫秒），点句对齐与微调共用 */
export const LYRICS_OFFSET_LIMIT = 10000;
/** 偏移步进（毫秒） */
export const LYRICS_OFFSET_STEP = 50;

/** 吸附到步进并限制在范围内 */
export const normalizeLyricsOffset = (ms: number) => {
  const snapped = Math.round(ms / LYRICS_OFFSET_STEP) * LYRICS_OFFSET_STEP;
  return Math.max(-LYRICS_OFFSET_LIMIT, Math.min(LYRICS_OFFSET_LIMIT, snapped));
};
