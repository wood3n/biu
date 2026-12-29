/** 批量操作单项结果状态：歌词匹配 + 删除共用 */
export type BatchResultStatus = "matched" | "pending" | "skipped" | "miss" | "failed" | "deleted" | "delete-failed";

/** 批量操作单项结果，供结果详情弹窗展示 */
export interface BatchResultItem {
  id: string;
  title: string;
  status: BatchResultStatus;
  /** 失败/未命中等附加说明，可选 */
  message?: string;
  /** 歌曲文件路径；歌词匹配结果用于「采用 / 手动搜索」写回 */
  path?: string;
  /** 候选与本地的时长差（秒），单独成列展示 */
  durationDiff?: number;
  /** 手动搜索的预填关键词 */
  keyword?: string;
  /** pending 状态下待确认的候选歌词 */
  lyric?: string;
}
