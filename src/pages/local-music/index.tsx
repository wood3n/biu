import { useEffect, useMemo, useRef, useState } from "react";

import { addToast, Button, Checkbox, Select, SelectItem, Skeleton } from "@heroui/react";
import {
  RiCheckboxMultipleLine,
  RiCloseLine,
  RiDeleteBinLine,
  RiFileList3Line,
  RiFolderAddLine,
  RiMagicLine,
  RiRefreshLine,
  RiPlayFill,
  RiPlayListAddLine,
} from "@remixicon/react";
import { useVirtualizer } from "@tanstack/react-virtual";

import Empty from "@/components/empty";
import IconButton from "@/components/icon-button";
import ScrollContainer, { type ScrollRefObject } from "@/components/scroll-container";
import SearchButton from "@/components/search-button";
import { useLocateLocalSong } from "@/store/locate-local-song";
import { useModalStore } from "@/store/modal";
import { selectPlayItem, usePlayList } from "@/store/play-list";
import { useSettings } from "@/store/settings";

import type { BatchResultItem } from "./batch-result";

import AddToPlaylistModal from "./add-to-playlist-modal";
import BatchResultModal from "./batch-result-modal";
import LocalMusicItemRow from "./item";
import MatchLyricsModal from "./match-lyrics-modal";
import { useBatchMatchLyrics, type MatchOptions } from "./use-batch-match-lyrics";

const rowHeight = 42;
const gridCols = "grid-cols-[40px_minmax(0,1fr)_100px_100px_100px_100px_40px]";
const skeletonRows = 10;
const dirNameCollator = new Intl.Collator("zh-CN", { numeric: true, sensitivity: "base" });

const getDirName = (p: string) => {
  const trimmed = p.replace(/[\\/]+$/, "");
  const parts = trimmed.split(/[/\\]/);
  return parts[parts.length - 1] || trimmed;
};

const LocalMusicPage = () => {
  const localDirs = useSettings(s => s.localMusicDirs);
  const updateSettings = useSettings(s => s.update);
  const onOpenConfirmModal = useModalStore(s => s.onOpenConfirmModal);
  const [list, setList] = useState<LocalMusicItem[]>([]);
  const [selectedDir, setSelectedDir] = useState<string>("all");
  const [keyword, setKeyword] = useState<string>("");
  const scrollRef = useRef<ScrollRefObject | null>(null);
  const playItem = usePlayList(selectPlayItem);

  const { progress: matchProgress, start: startBatchMatch } = useBatchMatchLyrics();

  // 匹配歌词设置弹窗：批量与单行共用，targets 为待匹配的本地歌曲
  const [matchModalOpen, setMatchModalOpen] = useState(false);
  const [matchTargets, setMatchTargets] = useState<LocalMusicItem[]>([]);

  const openMatchModal = (targets: LocalMusicItem[]) => {
    if (!targets.length) return;
    setMatchTargets(targets);
    setMatchModalOpen(true);
  };

  // 批量操作结果详情弹窗：歌词匹配 / 删除完成后留存可回看，解决 toast 一闪而过
  const [resultOpen, setResultOpen] = useState(false);
  const [resultTitle, setResultTitle] = useState("");
  const [resultItems, setResultItems] = useState<BatchResultItem[]>([]);
  // 最近一次歌词匹配结果：关掉弹窗后可从工具栏重新打开
  const [matchResults, setMatchResults] = useState<BatchResultItem[]>([]);
  const pendingCount = useMemo(() => matchResults.filter(i => i.status === "pending").length, [matchResults]);

  const openResult = (title: string, items: BatchResultItem[]) => {
    if (!items.length) return;
    setResultTitle(title);
    setResultItems(items);
    setResultOpen(true);
  };

  const confirmMatch = async (opts: MatchOptions) => {
    const results = await startBatchMatch(matchTargets, opts);
    setMatchResults(results);
    openResult("歌词匹配结果", results);
  };

  // 添加到播放列表弹窗：按目录勾选，默认全选
  const [addModalOpen, setAddModalOpen] = useState(false);

  const confirmAddByDirs = (selectedDirs: string[]) => {
    const dirSet = new Set(selectedDirs);
    addSongsToPlaylist(orderedList.filter(i => dirSet.has(i.dir)));
  };

  // 批量操作模式：行首复选框，顶部按钮作用于已勾选项
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());

  // 目录下拉受控：点叉移除前先关闭，避免下拉浮层挡住确认弹窗
  const [dirSelectOpen, setDirSelectOpen] = useState(false);

  // 首次扫描是否已完成：定位时若列表尚未扫出，先等待而非误报"未找到"
  const [scanned, setScanned] = useState(false);
  // 扫描进行中：列表为空时显示骨架行占位，刷新按钮显示加载态
  const [scanning, setScanning] = useState(() => Boolean(localDirs?.length));

  useEffect(() => {
    // 目录快速变化时丢弃过期的扫描结果，避免旧结果覆盖新结果
    let cancelled = false;
    const init = async () => {
      if (localDirs?.length) {
        setScanning(true);
        try {
          const data = await window.electron.scanLocalMusic(localDirs);
          if (!cancelled) setList(data);
        } finally {
          if (!cancelled) setScanning(false);
        }
      } else {
        setList([]);
        setScanning(false);
      }
      if (!cancelled) setScanned(true);
    };
    init();
    return () => {
      cancelled = true;
    };
  }, [localDirs]);

  // 目录按名称排序展示（拼音/数字自然顺序），同名时按完整路径；设置中仍保留添加顺序
  const sortedDirs = useMemo(
    () =>
      (localDirs || [])
        .map(dir => ({ dir, name: getDirName(dir) }))
        .toSorted((a, b) => dirNameCollator.compare(a.name, b.name) || dirNameCollator.compare(a.dir, b.dir)),
    [localDirs],
  );

  // 歌曲按所属目录的排序先后排列，同一目录内保持扫描顺序
  const orderedList = useMemo(() => {
    const rank = new Map(sortedDirs.map((d, i) => [d.dir, i]));
    return list.toSorted((a, b) => (rank.get(a.dir) ?? Infinity) - (rank.get(b.dir) ?? Infinity));
  }, [list, sortedDirs]);

  const filtered = useMemo(() => {
    return orderedList
      .filter(item => (selectedDir === "all" ? true : item.dir === selectedDir))
      .filter(item => (keyword ? item.title.toLowerCase().includes(keyword.toLowerCase()) : true));
  }, [orderedList, selectedDir, keyword]);

  const exitSelectMode = () => {
    setSelectMode(false);
    setSelectedIds(new Set());
  };

  const toggleSelect = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allSelected = filtered.length > 0 && filtered.every(i => selectedIds.has(i.id));

  const toggleSelectAll = () => {
    setSelectedIds(allSelected ? new Set() : new Set(filtered.map(i => i.id)));
  };

  const selectedSongs = useMemo(() => filtered.filter(i => selectedIds.has(i.id)), [filtered, selectedIds]);

  const addSongsToPlaylist = (songs: LocalMusicItem[]) => {
    if (!songs.length) return;
    usePlayList.getState().addList(
      songs.map(i => ({
        type: "audio" as const,
        source: "local" as const,
        id: i.id,
        title: i.title,
        audioUrl: toFileUrl(i.path),
      })),
    );
    addToast({ title: `${songs.length}首歌曲已添加到播放列表`, color: "success" });
  };

  const toFileUrl = (p: string) => `file://${p.replace(/\\/g, "/")}`;

  // 按已配置目录统计歌曲数，供添加弹窗勾选；保留无歌曲目录便于用户知晓为空
  const dirOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of list) counts.set(item.dir, (counts.get(item.dir) || 0) + 1);
    return sortedDirs.map(d => ({ ...d, count: counts.get(d.dir) || 0 }));
  }, [list, sortedDirs]);

  const rowVirtualizer = useVirtualizer({
    count: filtered.length,
    getScrollElement: () => scrollRef.current?.osInstance()?.elements().viewport as HTMLElement | null,
    estimateSize: () => rowHeight,
    overscan: 10,
  });

  // 左下角播放栏请求定位：滚动到该本地歌所在行。若被目录/搜索过滤隐藏，先清过滤再于 filtered 更新后滚动
  const locateNonce = useLocateLocalSong(s => s.nonce);
  const pendingLocateId = useRef<string | null>(null);

  useEffect(() => {
    const { targetId } = useLocateLocalSong.getState();
    if (!targetId) return;
    useLocateLocalSong.getState().clear();
    // 仅记录待定位 id 并清空过滤；是否存在交给下方 effect 在列表扫出后判定，避免初次挂载列表未就绪时误报
    pendingLocateId.current = targetId;
    setSelectedDir("all");
    setKeyword("");
  }, [locateNonce]);

  // 依赖 locateNonce：本就在本页且无过滤可清时，filtered 引用不变，仅靠它无法触发滚动
  useEffect(() => {
    const targetId = pendingLocateId.current;
    if (!targetId) return;
    const idx = filtered.findIndex(i => i.id === targetId);
    if (idx >= 0) {
      pendingLocateId.current = null;
      rowVirtualizer.scrollToIndex(idx, { align: "center" });
      return;
    }
    // 扫描已完成但仍找不到 → 确实不在已扫描目录内；扫描未完成则继续等待 list 更新
    if (scanned && !list.some(i => i.id === targetId)) {
      pendingLocateId.current = null;
      addToast({ title: "未在列表中找到该歌曲", color: "warning" });
    }
  }, [filtered, list, scanned, locateNonce, rowVirtualizer]);

  const playAll = async () => {
    await usePlayList.getState().playList(
      orderedList.map(i => ({
        type: "audio" as const,
        source: "local" as const,
        id: i.id,
        title: i.title,
        audioUrl: toFileUrl(i.path),
      })),
    );
  };

  const addDirectory = async () => {
    // 默认打开上次添加目录的上级，方便连续添加同级目录
    const lastDir = localDirs?.[localDirs.length - 1];
    const defaultPath = lastDir ? lastDir.replace(/[\\/]+$/, "").replace(/[\\/][^\\/]*$/, "") || lastDir : undefined;
    const picked = await window.electron.selectDirectories({ defaultPath });
    if (!picked.length) return;

    // 扫描是递归的：已被现有目录包含的子目录跳过；新目录若包含现有目录，则替换掉这些子目录，避免歌曲重复
    const caseInsensitive = window.electron.getPlatform() !== "linux";
    const norm = (d: string) => {
      const n = d.replace(/[\\/]+/g, "/").replace(/\/+$/, "");
      return caseInsensitive ? n.toLowerCase() : n;
    };
    const covers = (parent: string, child: string) => {
      const p = norm(parent);
      const c = norm(child);
      return c === p || c.startsWith(`${p}/`);
    };

    let next = [...(localDirs || [])];
    let added = 0;
    let skipped = 0;
    for (const dir of picked) {
      if (next.some(d => covers(d, dir))) {
        skipped++;
        continue;
      }
      next = [...next.filter(d => !covers(dir, d)), dir];
      added++;
    }

    if (added) {
      updateSettings({ localMusicDirs: next });
      setSelectedDir("all");
    }
    addToast({
      title: added ? `已添加 ${added} 个目录` : "未添加新目录",
      description: skipped ? `${skipped} 个目录已存在或已被包含，已跳过` : undefined,
      color: added ? "success" : "warning",
    });
  };

  const removeDirectory = (dir: string) => {
    if (!dir || dir === "all") return;
    onOpenConfirmModal({
      title: "移除目录",
      description: "仅移除列表中的目录，不会删除本地文件",
      onConfirm: async () => {
        const next = (localDirs || []).filter(d => d !== dir);
        updateSettings({ localMusicDirs: next });
        if (selectedDir === dir) setSelectedDir("all");
        return true;
      },
      confirmText: "移除",
      type: "warning",
    });
  };

  const rescan = async () => {
    if (!localDirs?.length) {
      setList([]);
      return;
    }
    setScanning(true);
    try {
      const data = await window.electron.scanLocalMusic(localDirs);
      setList(data);
    } finally {
      setScanning(false);
    }
  };

  const openFile = async (filePath: string) => {
    await window.electron.showFileInFolder(filePath);
  };

  const playFile = async (song: LocalMusicItem) => {
    // 按需读取内嵌封面：有则播放面板显示封面，无则回退纯歌词
    const cover = await window.electron.readLocalCover(song.path);
    usePlayList.getState().play({
      id: song.id,
      source: "local" as const,
      type: "audio" as const,
      title: song.title,
      audioUrl: toFileUrl(song.path),
      cover: cover ?? undefined,
    });
  };

  const addToNext = (song: LocalMusicItem) => {
    usePlayList.getState().addToNext({
      id: song.id,
      source: "local" as const,
      type: "audio" as const,
      title: song.title,
      audioUrl: toFileUrl(song.path),
    });
  };

  const addToPlayList = (song: LocalMusicItem) => {
    usePlayList.getState().addList([
      {
        id: song.id,
        source: "local" as const,
        type: "audio" as const,
        title: song.title,
        audioUrl: toFileUrl(song.path),
      },
    ]);

    addToast({
      title: "已添加到播放列表",
      color: "success",
    });
  };

  const deleteFile = (song: LocalMusicItem) => {
    onOpenConfirmModal({
      title: "删除文件",
      description: (
        <>
          <div className="text-foreground truncate font-medium">{song.title}</div>
          <div>该操作会删除本地文件且不可恢复，请谨慎操作</div>
        </>
      ),
      onConfirm: async () => {
        const ok = await window.electron.deleteLocalMusicFile(song.path);
        if (ok) {
          setList(prev => prev.filter(i => i.path !== song.path));
          return true;
        }
        return false;
      },
      confirmText: "删除",
      type: "danger",
    });
  };

  const deleteSongs = (songs: LocalMusicItem[]) => {
    if (!songs.length) return;
    onOpenConfirmModal({
      title: "批量删除文件",
      description: (
        <>
          <div className="text-foreground font-medium">即将删除 {songs.length} 个本地文件</div>
          <div>该操作会删除本地文件且不可恢复，请谨慎操作</div>
        </>
      ),
      onConfirm: async () => {
        const results: BatchResultItem[] = [];
        const okPaths: string[] = [];
        for (const song of songs) {
          const ok = await window.electron.deleteLocalMusicFile(song.path);
          results.push({ id: song.id, title: song.title, status: ok ? "deleted" : "delete-failed" });
          if (ok) okPaths.push(song.path);
        }
        if (okPaths.length) {
          const okSet = new Set(okPaths);
          setList(prev => prev.filter(i => !okSet.has(i.path)));
        }
        exitSelectMode();
        openResult("批量删除结果", results);
        return true;
      },
      confirmText: "删除",
      type: "danger",
    });
  };

  return (
    <ScrollContainer ref={scrollRef} enableBackToTop className="h-full w-full px-4">
      <div className="bg-background sticky top-0 z-20 pb-2">
        <div className="mb-2 flex items-center justify-between">
          <h1 className="flex items-center space-x-1">本地音乐</h1>
          <div className="flex items-center space-x-1">
            <Button size="sm" variant="flat" startContent={<RiFolderAddLine size={18} />} onPress={addDirectory}>
              添加目录
            </Button>
          </div>
        </div>
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {selectMode ? (
              <>
                <Button size="md" variant="flat" color="default" onPress={toggleSelectAll}>
                  {allSelected ? "取消全选" : "全选"}
                </Button>

                <IconButton
                  size="md"
                  variant="flat"
                  color="default"
                  tooltip="添加到播放列表"
                  isDisabled={!selectedSongs.length}
                  onPress={() => addSongsToPlaylist(selectedSongs)}
                >
                  <RiPlayListAddLine size={18} />
                </IconButton>

                <IconButton
                  size="md"
                  variant="flat"
                  color="default"
                  tooltip={
                    matchProgress.running
                      ? `匹配中 ${matchProgress.done}/${matchProgress.total}`
                      : `一键匹配歌词${selectedSongs.length ? `（${selectedSongs.length}）` : ""}`
                  }
                  isLoading={matchProgress.running}
                  isDisabled={!selectedSongs.length}
                  onPress={() => openMatchModal(selectedSongs)}
                >
                  <RiMagicLine size={18} />
                </IconButton>

                <IconButton
                  size="md"
                  variant="flat"
                  color="danger"
                  tooltip="删除所选"
                  isDisabled={!selectedSongs.length}
                  onPress={() => deleteSongs(selectedSongs)}
                >
                  <RiDeleteBinLine size={18} />
                </IconButton>
              </>
            ) : (
              <>
                {/* 常驻渲染、无歌曲时禁用：避免扫描完成后按钮突然出现导致工具栏跳动 */}
                <Button
                  color="primary"
                  className="dark:text-black"
                  startContent={<RiPlayFill size={18} />}
                  isDisabled={!list.length}
                  onPress={playAll}
                >
                  播放全部
                </Button>

                <IconButton
                  size="md"
                  variant="flat"
                  color="default"
                  tooltip="添加到播放列表"
                  isDisabled={!list.length}
                  onPress={() => setAddModalOpen(true)}
                >
                  <RiPlayListAddLine size={18} />
                </IconButton>

                <Button
                  size="md"
                  variant="flat"
                  color="default"
                  startContent={!matchProgress.running && <RiMagicLine size={18} />}
                  isLoading={matchProgress.running}
                  isDisabled={!filtered.length && !matchProgress.running}
                  onPress={() => openMatchModal(filtered)}
                >
                  {matchProgress.running ? `匹配中 ${matchProgress.done}/${matchProgress.total}` : "一键匹配歌词"}
                </Button>

                {Boolean(matchResults.length) && !matchProgress.running && (
                  <Button
                    size="md"
                    variant="flat"
                    color={pendingCount ? "warning" : "default"}
                    startContent={<RiFileList3Line size={18} />}
                    onPress={() => openResult("歌词匹配结果", matchResults)}
                  >
                    {pendingCount ? `匹配结果 · ${pendingCount} 待确认` : "匹配结果"}
                  </Button>
                )}
              </>
            )}
          </div>
          <div className="flex items-center gap-2">
            <SearchButton
              onSearch={val => {
                setKeyword(val);
              }}
            />
            <Select
              className="w-[200px]"
              disallowEmptySelection
              isOpen={dirSelectOpen}
              onOpenChange={setDirSelectOpen}
              listboxProps={{
                color: "primary",
                hideSelectedIcon: true,
              }}
              items={[{ key: "all", label: "全部目录" }, ...sortedDirs.map(d => ({ key: d.dir, label: d.name }))]}
              selectedKeys={[selectedDir]}
              onSelectionChange={keys => {
                const v = Array.from(keys as Set<string>)[0];
                setSelectedDir(v);
              }}
            >
              {item => (
                <SelectItem
                  key={item.key}
                  endContent={
                    item.key === "all" ? undefined : (
                      <span
                        role="button"
                        tabIndex={-1}
                        aria-label="移除目录"
                        className="text-foreground-400 hover:text-danger flex items-center"
                        onClick={e => {
                          e.stopPropagation();
                          setDirSelectOpen(false);
                          removeDirectory(item.key);
                        }}
                      >
                        <RiCloseLine size={16} />
                      </span>
                    )
                  }
                >
                  {item.label as string}
                </SelectItem>
              )}
            </Select>
            <IconButton variant="flat" size="md" color="default" tooltip="刷新" isLoading={scanning} onPress={rescan}>
              <RiRefreshLine size={18} />
            </IconButton>
            {/* 右侧按钮组右对齐：只放常驻按钮，条件出现的按钮会把左边的按钮挤动 */}
            <IconButton
              variant="flat"
              size="md"
              color={selectMode ? "primary" : "default"}
              tooltip={selectMode ? "退出批量操作" : "批量操作"}
              isDisabled={!list.length && !selectMode}
              onPress={() => (selectMode ? exitSelectMode() : setSelectMode(true))}
            >
              <RiCheckboxMultipleLine size={18} />
            </IconButton>
          </div>
        </div>
        <div className={`text-foreground-500 grid w-full ${gridCols} items-center gap-4 rounded-md px-2 py-1 text-xs`}>
          <div className="flex items-center justify-center">
            {selectMode ? (
              <Checkbox size="sm" isSelected={allSelected} onValueChange={toggleSelectAll} aria-label="全选" />
            ) : (
              "#"
            )}
          </div>
          <div>标题</div>
          <div className="text-right">大小</div>
          <div className="text-right">格式</div>
          <div className="text-right">时长</div>
          <div className="text-right">创建时间</div>
          <div className="text-right" />
        </div>
      </div>
      {scanning && !list.length ? (
        // 骨架行与真实行同高同列宽，数据返回时列表不跳动
        <div aria-busy="true" aria-label="正在扫描本地音乐">
          {Array.from({ length: skeletonRows }, (_, i) => (
            <div key={i} className="flex items-center p-2" style={{ height: rowHeight }}>
              <div className={`grid w-full ${gridCols} items-center gap-4`}>
                <Skeleton className="mx-auto h-3 w-5 rounded" />
                <Skeleton className="h-3 rounded" style={{ width: `${40 + ((i * 37) % 45)}%` }} />
                <Skeleton className="ml-auto h-3 w-12 rounded" />
                <Skeleton className="ml-auto h-3 w-8 rounded" />
                <Skeleton className="ml-auto h-3 w-10 rounded" />
                <Skeleton className="ml-auto h-3 w-16 rounded" />
                <div />
              </div>
            </div>
          ))}
        </div>
      ) : !localDirs?.length ? (
        <div className="flex flex-col items-center">
          <Empty title="还没有添加音乐目录" className="pb-4" />
          <Button color="primary" variant="flat" startContent={<RiFolderAddLine size={18} />} onPress={addDirectory}>
            添加目录
          </Button>
        </div>
      ) : !list.length ? (
        <Empty title="目录中未找到音乐文件" />
      ) : filtered.length === 0 ? (
        <Empty title="没有符合条件的歌曲" />
      ) : (
        <div className="relative">
          <div
            style={{
              height: rowVirtualizer.getTotalSize(),
              position: "relative",
              width: "100%",
            }}
          >
            {rowVirtualizer.getVirtualItems().map(vItem => {
              const song = filtered[vItem.index];

              return (
                <div
                  key={vItem.key}
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width: "100%",
                    height: rowHeight,
                    transform: `translateY(${vItem.start}px)`,
                  }}
                >
                  <LocalMusicItemRow
                    data={song}
                    isPlaying={playItem?.id === song.id}
                    index={vItem.index + 1}
                    selectMode={selectMode}
                    selected={selectedIds.has(song.id)}
                    onToggleSelect={() => toggleSelect(song.id)}
                    onAddToNext={() => addToNext(song)}
                    onAddToPlayList={() => addToPlayList(song)}
                    onMatchLyrics={() => openMatchModal([song])}
                    onPlay={() => playFile(song)}
                    onOpen={() => openFile(song.path)}
                    onDelete={() => deleteFile(song)}
                  />
                </div>
              );
            })}
          </div>
        </div>
      )}
      <MatchLyricsModal
        isOpen={matchModalOpen}
        count={matchTargets.length}
        onOpenChange={setMatchModalOpen}
        onConfirm={confirmMatch}
      />
      <AddToPlaylistModal
        isOpen={addModalOpen}
        dirs={dirOptions}
        onOpenChange={setAddModalOpen}
        onConfirm={confirmAddByDirs}
      />
      <BatchResultModal
        isOpen={resultOpen}
        title={resultTitle}
        items={resultItems}
        onOpenChange={setResultOpen}
        onResolve={id => {
          const update = (prev: BatchResultItem[]) =>
            prev.map(i => (i.id === id ? { ...i, status: "matched" as const, lyric: undefined } : i));
          setResultItems(update);
          setMatchResults(update);
        }}
      />
    </ScrollContainer>
  );
};
export default LocalMusicPage;
