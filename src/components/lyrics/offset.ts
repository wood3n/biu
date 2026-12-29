/** 歌词偏移上限（毫秒），点句对齐与微调共用；仅用于拦截异常值 */
export const LYRICS_OFFSET_LIMIT = 300000;
/** 滑块默认范围（毫秒）；偏移超出时按此粒度扩展 */
export const LYRICS_OFFSET_SLIDER_RANGE = 10000;

/** 能容纳给定偏移的滑块范围 */
export const getSliderRange = (ms: number) =>
  Math.max(
    LYRICS_OFFSET_SLIDER_RANGE,
    Math.ceil(Math.abs(ms) / LYRICS_OFFSET_SLIDER_RANGE) * LYRICS_OFFSET_SLIDER_RANGE,
  );
/** 偏移步进（毫秒） */
export const LYRICS_OFFSET_STEP = 50;

/** 吸附到步进并限制在范围内 */
export const normalizeLyricsOffset = (ms: number) => {
  const snapped = Math.round(ms / LYRICS_OFFSET_STEP) * LYRICS_OFFSET_STEP;
  return Math.max(-LYRICS_OFFSET_LIMIT, Math.min(LYRICS_OFFSET_LIMIT, snapped));
};
