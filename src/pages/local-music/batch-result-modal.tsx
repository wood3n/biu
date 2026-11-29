import { useCallback, useMemo, useState } from "react";

import { Button, Modal, ModalBody, ModalContent, ModalHeader, addToast } from "@heroui/react";
import {
  RiCheckboxCircleFill,
  RiErrorWarningFill,
  RiIndeterminateCircleFill,
  RiQuestionFill,
  RiSearchEyeFill,
  type RemixiconComponentType,
} from "@remixicon/react";
import { twMerge } from "tailwind-merge";

import LyricsSearchModal, { type LyricsSearchTarget } from "@/components/lyrics-search-modal";
import { useCurrentLyrics } from "@/store/current-lyrics";
import { usePlayList } from "@/store/play-list";

import type { BatchResultItem, BatchResultStatus } from "./batch-result";

/** 各语义色对应的文字 / 浅底 class，避免动态拼接被 Tailwind 清除 */
const COLOR_CLASS = {
  success: { text: "text-success", soft: "bg-success/10" },
  warning: { text: "text-warning", soft: "bg-warning/10" },
  danger: { text: "text-danger", soft: "bg-danger/10" },
  default: { text: "text-foreground-500", soft: "bg-default-100" },
} as const;

type ColorKey = keyof typeof COLOR_CLASS;

/** 状态展示元数据：分组顺序即此处声明顺序 */
const STATUS_META: { status: BatchResultStatus; label: string; color: ColorKey; icon: RemixiconComponentType }[] = [
  { status: "pending", label: "待确认（低置信，未写入）", color: "warning", icon: RiQuestionFill },
  { status: "miss", label: "未命中", color: "warning", icon: RiSearchEyeFill },
  { status: "failed", label: "写入失败", color: "danger", icon: RiErrorWarningFill },
  { status: "delete-failed", label: "删除失败", color: "danger", icon: RiErrorWarningFill },
  { status: "matched", label: "已匹配", color: "success", icon: RiCheckboxCircleFill },
  { status: "deleted", label: "已删除", color: "success", icon: RiCheckboxCircleFill },
  { status: "skipped", label: "已跳过（已有歌词）", color: "default", icon: RiIndeterminateCircleFill },
];

interface Props {
  isOpen: boolean;
  title: string;
  items: BatchResultItem[];
  onOpenChange: (isOpen: boolean) => void;
  /** 用户在弹窗内处理了某项（采用候选 / 手动搜索采用），由父组件更新状态 */
  onResolve?: (id: string, status: BatchResultStatus) => void;
}

/** 本地文件 URL 与路径比对（忽略 file:// 前缀、分隔符与大小写） */
function isSameFile(audioUrl: string | undefined, path: string) {
  if (!audioUrl) return false;
  const norm = (p: string) =>
    p
      .replace(/^file:\/\//, "")
      .replace(/\\/g, "/")
      .toLowerCase();
  return norm(audioUrl) === norm(path);
}

/** 时长差配色：≤1s 绿，≤2s 常规，更大偏黄 */
function diffClass(diff: number) {
  if (diff <= 1) return "text-success";
  if (diff <= 2) return "text-foreground-500";
  return "text-warning";
}

/** 写入的正是当前播放的本地歌曲时，同步刷新正在显示的歌词 */
function syncIfPlaying(path: string, lyric?: string) {
  const current = usePlayList.getState().getPlayItem();
  if (current?.source === "local" && isSameFile(current.audioUrl, path)) {
    useCurrentLyrics.getState().adopt(lyric);
  }
}

const BatchResultModal = ({ isOpen, title, items, onOpenChange, onResolve }: Props) => {
  const [searchItem, setSearchItem] = useState<BatchResultItem | null>(null);
  const [acceptingId, setAcceptingId] = useState<string | null>(null);
  /** 全部采用进度；null 表示未在批量采用 */
  const [bulk, setBulk] = useState<{ done: number; total: number } | null>(null);

  const searchTarget = useMemo<LyricsSearchTarget | undefined>(
    () => (searchItem?.path ? { path: searchItem.path, keyword: searchItem.keyword || searchItem.title } : undefined),
    [searchItem],
  );

  /** 写回单个待确认候选，成功返回 true */
  const writeItem = useCallback(
    async (item: BatchResultItem) => {
      if (!item.path || !item.lyric) return false;
      try {
        const ok = await window.electron.writeLocalLyrics(item.path, item.lyric);
        if (!ok) return false;
        syncIfPlaying(item.path, item.lyric);
        onResolve?.(item.id, "matched");
        return true;
      } catch {
        return false;
      }
    },
    [onResolve],
  );

  /** 采用单个待确认候选 */
  const accept = useCallback(
    async (item: BatchResultItem) => {
      setAcceptingId(item.id);
      const ok = await writeItem(item);
      setAcceptingId(null);
      if (!ok) addToast({ title: "歌词写入文件失败", color: "danger" });
    },
    [writeItem],
  );

  /** 全部采用：逐首写回，失败的留在待确认 */
  const acceptAll = useCallback(
    async (list: BatchResultItem[]) => {
      const targets = list.filter(i => i.path && i.lyric);
      if (!targets.length) return;
      let failed = 0;
      setBulk({ done: 0, total: targets.length });
      for (let i = 0; i < targets.length; i += 1) {
        if (!(await writeItem(targets[i]))) failed += 1;
        setBulk({ done: i + 1, total: targets.length });
      }
      setBulk(null);
      addToast({
        title: `已采用 ${targets.length - failed} 首`,
        description: failed ? `${failed} 首写入失败，仍在待确认` : undefined,
        color: failed ? "warning" : "success",
      });
    },
    [writeItem],
  );

  /** 手动搜索弹窗内已写回文件 */
  const handleSearchAdopted = useCallback(
    (lyricsText?: string) => {
      if (!searchItem?.path) return;
      syncIfPlaying(searchItem.path, lyricsText);
      onResolve?.(searchItem.id, "matched");
      setSearchItem(null);
    },
    [searchItem, onResolve],
  );

  // 按状态分组，保留 STATUS_META 顺序，空组不展示
  const groups = useMemo(() => {
    return STATUS_META.map(meta => ({
      ...meta,
      cc: COLOR_CLASS[meta.color],
      list: items.filter(i => i.status === meta.status),
    })).filter(g => g.list.length > 0);
  }, [items]);

  return (
    <Modal
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      radius="md"
      placement="center"
      size="3xl"
      scrollBehavior="inside"
    >
      <ModalContent>
        <ModalHeader className="pb-2">{title}</ModalHeader>
        <ModalBody className="gap-4 pb-6">
          {groups.length === 0 ? (
            <div className="text-foreground-500 py-6 text-center text-sm">暂无结果</div>
          ) : (
            <div className="space-y-3">
              {groups.map(group => {
                const Icon = group.icon;
                return (
                  <section key={group.status} className="border-default-200 overflow-hidden rounded-xl border">
                    <div className={twMerge("flex items-center gap-2 px-3 py-2", group.cc.soft)}>
                      <Icon size={16} className={group.cc.text} />
                      <span className={twMerge("text-sm font-medium", group.cc.text)}>{group.label}</span>
                      <span className="text-foreground-500 ml-auto text-xs tabular-nums">{group.list.length} 首</span>
                      {group.status === "pending" && (
                        <Button
                          size="sm"
                          color="primary"
                          className="h-6 min-w-0 px-2 dark:text-black"
                          isLoading={Boolean(bulk)}
                          isDisabled={acceptingId !== null}
                          onPress={() => acceptAll(group.list)}
                        >
                          {bulk ? `采用中 ${bulk.done}/${bulk.total}` : "全部采用"}
                        </Button>
                      )}
                    </div>
                    <ul className="divide-default-100 divide-y">
                      {group.list.map(item => (
                        <li key={item.id} className="hover:bg-default-50 flex items-center gap-2 px-3 py-2 text-sm">
                          <span className="w-[38%] min-w-0 shrink-0 truncate" title={item.title}>
                            {item.title}
                          </span>
                          <span className="text-foreground-400 min-w-0 flex-1 truncate text-xs" title={item.message}>
                            {item.message}
                          </span>
                          {item.durationDiff !== undefined && (
                            <span
                              className={twMerge(
                                "w-14 shrink-0 text-right text-xs tabular-nums",
                                diffClass(item.durationDiff),
                              )}
                              title="与本地时长差"
                            >
                              ±{item.durationDiff.toFixed(1)}s
                            </span>
                          )}
                          {item.path && (item.status === "pending" || item.status === "miss") && (
                            <div className="flex shrink-0 gap-1">
                              {item.status === "pending" && item.lyric && (
                                <Button
                                  size="sm"
                                  variant="flat"
                                  color="primary"
                                  className="h-6 min-w-0 px-2"
                                  isLoading={acceptingId === item.id}
                                  isDisabled={Boolean(bulk)}
                                  onPress={() => accept(item)}
                                >
                                  采用
                                </Button>
                              )}
                              <Button
                                size="sm"
                                variant="flat"
                                className="h-6 min-w-0 px-2"
                                onPress={() => setSearchItem(item)}
                              >
                                搜索
                              </Button>
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                  </section>
                );
              })}
            </div>
          )}
        </ModalBody>
      </ModalContent>
      <LyricsSearchModal
        isOpen={Boolean(searchTarget)}
        target={searchTarget}
        onOpenChange={open => !open && setSearchItem(null)}
        onLyricsAdopted={handleSearchAdopted}
      />
    </Modal>
  );
};

export default BatchResultModal;
