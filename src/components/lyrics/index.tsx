import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Button, Tooltip, useDisclosure } from "@heroui/react";
import { RiFocus3Line, RiTBoxLine } from "@remixicon/react";
import clsx from "classnames";
import { useShallow } from "zustand/react/shallow";

import { createTranslationLookup, findActiveLyricIndex } from "@/common/utils/lyrics";
import { useCurrentLyrics } from "@/store/current-lyrics";
import { usePlayList } from "@/store/play-list";
import { usePlayProgress } from "@/store/play-progress";

import IconButton from "../icon-button";
import LyricsSearchModal from "../lyrics-search-modal";
import FontSizeControl from "./font-size-control";
import { normalizeLyricsOffset } from "./offset";
import OffsetControl from "./offset-control";

/** 鼠标离开歌词区后恢复自动跟随的延迟（毫秒） */
const RESUME_FOLLOW_DELAY = 3000;

const activeTextBase = "text-white drop-shadow-[0_4px_24px_rgba(0,0,0,0.35)]";

const Lyrics = ({ color, centered, showControls }: { color?: string; centered?: boolean; showControls?: boolean }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const lineRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const [centerPadding, setCenterPadding] = useState(0);
  // 用户手动滚动歌词时暂停自动跟随，便于挑选要对齐的句子
  const [isBrowsing, setIsBrowsing] = useState(false);
  const resumeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { lyrics, translatedLyrics, offset, fontSize, isLoading, setOffset, setFontSize, adopt } = useCurrentLyrics(
    useShallow(s => ({
      lyrics: s.lyrics,
      translatedLyrics: s.translatedLyrics,
      offset: s.offset,
      fontSize: s.fontSize,
      isLoading: s.isLoading,
      setOffset: s.setOffset,
      setFontSize: s.setFontSize,
      adopt: s.adopt,
    })),
  );
  // 只订阅当前行索引：进度每秒更新约 4 次，行索引变化时才需要重渲染整份歌词
  const activeIndex = usePlayProgress(s => findActiveLyricIndex(lyrics, s.currentTime * 1000 + offset));
  // 对齐按钮只在暂停时显示：先暂停在某句开唱处，再点该句对齐
  const isPlaying = usePlayList(s => s.isPlaying);

  const {
    isOpen: isSearchOpen,
    onOpen: onOpenSearch,
    onClose: onCloseSearch,
    onOpenChange: setIsSearchOpen,
  } = useDisclosure();

  // 挂载期间声明使用当前歌词，切歌时由 store 负责加载
  useEffect(() => useCurrentLyrics.getState().acquire(), []);

  const findTranslation = useMemo(() => createTranslationLookup(translatedLyrics), [translatedLyrics]);

  const updateCenterPadding = useCallback(() => {
    if (activeIndex < 0) {
      setCenterPadding(0);
      return;
    }

    const measure = () => {
      const containerHeight = containerRef.current?.clientHeight ?? 0;
      const lineHeight = lineRefs.current[activeIndex]?.clientHeight ?? 0;
      if (containerHeight > 0 && lineHeight > 0) {
        const padding = Math.max(0, containerHeight / 2 - lineHeight / 2);
        setCenterPadding(padding);
        return true;
      }
      return false;
    };

    if (!measure()) {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
      }
      rafIdRef.current = requestAnimationFrame(() => {
        rafIdRef.current = null;
        void measure();
      });
    }
  }, [activeIndex]);

  const handleLyricsAdopted = useCallback(
    (nextLyrics?: string, nextTLyrics?: string) => {
      onCloseSearch();
      adopt(nextLyrics, nextTLyrics);
    },
    [adopt, onCloseSearch],
  );

  useEffect(() => {
    updateCenterPadding();
  }, [updateCenterPadding, fontSize, lyrics.length]);

  useEffect(() => {
    return () => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, [activeIndex]);

  useEffect(() => {
    const handleResize = () => updateCenterPadding();
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, [updateCenterPadding]);

  const clearResumeTimer = useCallback(() => {
    if (resumeTimerRef.current !== null) {
      clearTimeout(resumeTimerRef.current);
      resumeTimerRef.current = null;
    }
  }, []);

  const stopFollowing = useCallback(() => {
    clearResumeTimer();
    setIsBrowsing(true);
  }, [clearResumeTimer]);

  const resumeFollowing = useCallback(() => {
    clearResumeTimer();
    setIsBrowsing(false);
  }, [clearResumeTimer]);

  const scheduleResume = useCallback(() => {
    clearResumeTimer();
    resumeTimerRef.current = setTimeout(() => {
      resumeTimerRef.current = null;
      setIsBrowsing(false);
    }, RESUME_FOLLOW_DELAY);
  }, [clearResumeTimer]);

  useEffect(() => clearResumeTimer, [clearResumeTimer]);

  // 切歌或换歌词后恢复自动跟随
  useEffect(() => {
    resumeFollowing();
  }, [lyrics, resumeFollowing]);

  // 在该句开唱时点击：调整偏移使该句恰好成为当前句
  const alignToLine = useCallback(
    (line: LyricLine) => {
      const currentMs = usePlayProgress.getState().currentTime * 1000;
      setOffset(normalizeLyricsOffset(line.time - currentMs));
      resumeFollowing();
    },
    [setOffset, resumeFollowing],
  );

  useEffect(() => {
    const wrapper = containerRef.current;

    if (activeIndex < 0 || isBrowsing) return;

    const el = lineRefs.current[activeIndex];
    if (el && wrapper) {
      const top = el.offsetTop - wrapper.clientHeight / 2 + el.clientHeight / 2;
      wrapper.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
    }
  }, [activeIndex, centerPadding, isBrowsing]);

  const renderLine = (line: LyricLine, index: number) => {
    const isActive = index === activeIndex;
    const translation = findTranslation(line.time);
    const activeWeight = isActive ? "font-extrabold" : "font-normal";
    const activeShadow = isActive ? activeTextBase : "";

    return (
      <div
        key={`${line.time}-${index}`}
        ref={node => {
          lineRefs.current[index] = node;
        }}
        className={clsx(
          "group/line relative w-full transform-none py-2 transition-all duration-300 ease-out",
          // 右侧留出对齐按钮的位置；居中时两侧对称留白
          centered ? "px-14 text-center" : "pr-14 text-left",
          isActive ? "opacity-100" : "opacity-60 hover:opacity-90",
        )}
        style={{ fontSize: isActive ? fontSize * 1.5 : fontSize, transform: "none" }}
      >
        <div
          className={clsx("leading-snug break-words whitespace-pre-wrap", activeWeight, activeShadow)}
          style={{ color: color || undefined }}
        >
          {line.text}
        </div>
        {translation ? (
          <div className="mt-1 text-sm break-words whitespace-pre-wrap text-white/80">{translation}</div>
        ) : null}
        {!isPlaying && (
          <Tooltip closeDelay={0} placement="left" content="暂停在这句开唱处时点击，把歌词对齐到当前进度">
            <Button
              size="sm"
              radius="full"
              aria-label="对齐到此句"
              onPress={() => alignToLine(line)}
              startContent={<RiFocus3Line size={14} />}
              className="bg-foreground/20 text-foreground hover:bg-foreground/30 absolute top-1/2 right-0 h-7 min-w-0 -translate-y-1/2 gap-1 px-2 text-xs opacity-0 group-hover/line:opacity-100 focus-visible:opacity-100"
            >
              对齐
            </Button>
          </Tooltip>
        )}
      </div>
    );
  };

  return (
    <>
      <div className="group/lyrics relative flex h-full w-full items-center justify-center overflow-hidden">
        <div
          ref={containerRef}
          onWheel={stopFollowing}
          onTouchStart={stopFollowing}
          onMouseEnter={clearResumeTimer}
          onMouseLeave={() => {
            if (isBrowsing) scheduleResume();
          }}
          className="no-scrollbar relative h-full w-full max-w-4xl overflow-y-auto"
          style={{
            WebkitMaskImage:
              "linear-gradient(to bottom, transparent 0%, rgba(0,0,0,0.15) 6%, rgba(0,0,0,0.5) 12%, black 24%, black 76%, rgba(0,0,0,0.5) 88%, rgba(0,0,0,0.15) 94%, transparent 100%)",
            maskImage:
              "linear-gradient(to bottom, transparent 0%, rgba(0,0,0,0.15) 6%, rgba(0,0,0,0.5) 12%, black 24%, black 76%, rgba(0,0,0,0.5) 88%, rgba(0,0,0,0.15) 94%, transparent 100%)",
          }}
        >
          {lyrics.length ? (
            <div
              className="space-y-2"
              style={{
                paddingTop: centerPadding,
                paddingBottom: centerPadding,
              }}
            >
              {lyrics.map((line, index) => renderLine(line, index))}
            </div>
          ) : (
            <div className="text-foreground/70 flex h-full items-center justify-center">
              {isLoading ? "歌词加载中..." : "暂无歌词"}
            </div>
          )}
        </div>

        {showControls && (
          <div className="text-foreground/80 pointer-events-none absolute right-6 bottom-6 flex flex-col items-center space-y-3 text-sm transition-opacity duration-200">
            <div className="pointer-events-auto">
              <FontSizeControl value={fontSize} onChange={setFontSize} onOpenChange={() => {}} />
            </div>
            <div className="pointer-events-auto">
              <OffsetControl value={offset} onChange={setOffset} onOpenChange={() => {}} />
            </div>
            <div className="pointer-events-auto">
              <IconButton
                type="button"
                aria-label="搜索歌词"
                tooltip="搜索歌词"
                tooltipProps={{ placement: "left" }}
                onPress={onOpenSearch}
                className="bg-foreground/20 text-foreground hover:bg-foreground/30 min-w-0 rounded-full text-xs font-semibold"
              >
                <RiTBoxLine size={16} />
              </IconButton>
            </div>
          </div>
        )}
      </div>
      <LyricsSearchModal isOpen={isSearchOpen} onOpenChange={setIsSearchOpen} onLyricsAdopted={handleLyricsAdopted} />
    </>
  );
};

export default Lyrics;
