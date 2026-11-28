import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import {
  RiCloseLine,
  RiLockLine,
  RiLockUnlockLine,
  RiPaletteLine,
  RiPauseFill,
  RiPlayFill,
  RiSkipBackFill,
  RiSkipForwardFill,
} from "@remixicon/react";
import clsx from "classnames";

import { buildTranslationMap, findActiveLyricIndex, getLyricLineProgress } from "@/common/utils/lyrics";
import { useDesktopLyrics } from "@/store/desktop-lyrics";
import { DESKTOP_LYRICS_MAX_FONT_SIZE, DESKTOP_LYRICS_MIN_FONT_SIZE } from "@shared/settings/desktop-lyrics";

import { getColorPreset, nextColorPreset } from "./color-presets";
import { useLyricsReceiver } from "./use-lyrics-receiver";
import { useTransparentWindow } from "./use-transparent-window";
import { NO_DRAG_ATTR, useWindowDrag } from "./use-window-drag";

const FONT_SIZE_STEP = 2;
/** 锁定状态下鼠标静止多久后隐藏解锁按钮 */
const LOCKED_HOVER_TIMEOUT = 1500;
/** 长句自动缩小字号的下限比例 */
const MIN_FIT_RATIO = 0.6;

const textShadow = "drop-shadow(0 0 1px rgba(0,0,0,0.9)) drop-shadow(0 2px 4px rgba(0,0,0,0.55))";

const ToolButton = ({
  title,
  onClick,
  active,
  children,
  onMouseEnter,
  onMouseLeave,
}: {
  title: string;
  onClick: VoidFunction;
  active?: boolean;
  children: React.ReactNode;
  onMouseEnter?: VoidFunction;
  onMouseLeave?: VoidFunction;
}) => (
  <button
    type="button"
    title={title}
    aria-label={title}
    {...{ [NO_DRAG_ATTR]: "" }}
    onClick={onClick}
    onMouseEnter={onMouseEnter}
    onMouseLeave={onMouseLeave}
    className={clsx(
      "flex h-7 min-w-7 cursor-pointer items-center justify-center rounded-md px-1 text-sm transition-colors",
      "hover:bg-white/15 hover:text-white",
      active ? "text-white" : "text-white/75",
    )}
  >
    {children}
  </button>
);

/**
 * 根据容器宽度缩小过长的一行，避免被截断；返回应用到该行的字号。
 */
function useFitFontSize(text: string, fontSize: number) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const measureRef = useRef<HTMLSpanElement | null>(null);
  const [fitted, setFitted] = useState(fontSize);

  const measure = useCallback(() => {
    const container = containerRef.current;
    const span = measureRef.current;
    if (!container || !span) return;
    // scrollWidth 是当前字号下的宽度，换算回基准字号下的自然宽度，避免反复缩放
    const applied = Number.parseFloat(getComputedStyle(container).fontSize) || fontSize;
    const natural = (span.scrollWidth * fontSize) / applied;
    const available = container.clientWidth;
    const ratio = natural > 0 && natural > available ? available / natural : 1;
    setFitted(Math.round(fontSize * Math.max(MIN_FIT_RATIO, ratio)));
  }, [fontSize]);

  useLayoutEffect(() => {
    measure();
  }, [measure, text]);

  useEffect(() => {
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [measure]);

  return { containerRef, measureRef, fitted };
}

const DesktopLyrics = () => {
  useTransparentWindow();

  const { locked, fontSize, colorPreset, showTranslation, init, update } = useDesktopLyrics();
  const { content, isPlaying, durationMs, sendCommand, getCurrentTime, progressListenerRef } = useLyricsReceiver();
  const { handlers } = useWindowDrag(!locked);

  const [hovered, setHovered] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const activeIndexRef = useRef(-1);
  const progressElRef = useRef<HTMLSpanElement | null>(null);
  const hoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => init(), [init]);

  const lyrics = useMemo(() => content?.lyrics ?? [], [content]);
  const translationMap = useMemo(() => buildTranslationMap(content?.translatedLyrics ?? []), [content]);
  const color = getColorPreset(colorPreset);

  /** 计算当前行与行内进度：进度直接写入 CSS 变量，避免逐帧触发 React 渲染 */
  const tick = useCallback(() => {
    const ms = getCurrentTime() * 1000 + (content?.offset ?? 0);
    // 第一句开始前视为 -1，显示曲名
    const index = lyrics.length && ms >= lyrics[0].time ? findActiveLyricIndex(lyrics, ms) : -1;

    if (index !== activeIndexRef.current) {
      activeIndexRef.current = index;
      setActiveIndex(index);
    }

    const progress = index >= 0 ? getLyricLineProgress(lyrics, index, ms, durationMs) : 0;
    progressElRef.current?.style.setProperty("--p", progress.toFixed(4));
  }, [content, durationMs, getCurrentTime, lyrics]);

  useEffect(() => {
    tick();
    progressListenerRef.current = isPlaying ? null : tick;
    if (!isPlaying) return;

    let rafId = requestAnimationFrame(function loop() {
      tick();
      rafId = requestAnimationFrame(loop);
    });
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, progressListenerRef, tick]);

  const title = content?.title;
  const activeLine = activeIndex >= 0 ? lyrics[activeIndex] : undefined;
  const translation = activeLine && showTranslation ? translationMap.get(activeLine.time) : undefined;

  let mainText: string;
  let subText = "";
  if (activeLine) {
    mainText = activeLine.text;
    subText = translation ?? lyrics[activeIndex + 1]?.text ?? "";
  } else if (lyrics.length) {
    mainText = title || "Biu";
    subText = lyrics[0].text;
  } else if (content?.isLoading) {
    mainText = "歌词加载中...";
  } else if (title) {
    mainText = title;
    subText = "暂无歌词";
  } else {
    mainText = "Biu 桌面歌词";
  }

  const isSubTranslation = Boolean(activeLine && translation);
  const main = useFitFontSize(mainText, fontSize);
  const sub = useFitFontSize(subText, Math.round(fontSize * 0.7));

  const clearHoverTimer = () => {
    if (hoverTimerRef.current) {
      clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
  };

  useEffect(() => clearHoverTimer, []);

  // 锁定时鼠标事件由主进程转发，离开事件不可靠，静止一段时间后自动隐藏
  const handleMouseMove = () => {
    if (!hovered) setHovered(true);
    if (!locked) return;
    clearHoverTimer();
    hoverTimerRef.current = setTimeout(() => setHovered(false), LOCKED_HOVER_TIMEOUT);
  };

  const handleMouseLeave = () => {
    clearHoverTimer();
    setHovered(false);
  };

  const changeFontSize = (delta: number) => {
    const next = Math.min(DESKTOP_LYRICS_MAX_FONT_SIZE, Math.max(DESKTOP_LYRICS_MIN_FONT_SIZE, fontSize + delta));
    if (next !== fontSize) void update({ fontSize: next });
  };

  const showChrome = hovered && !locked;

  return (
    <div
      className={clsx("relative h-screen w-screen overflow-hidden select-none", !locked && "cursor-move")}
      onMouseEnter={handleMouseMove}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      {...handlers("move")}
    >
      <style>{`@keyframes desktop-lyrics-in { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }`}</style>

      <div
        className="pointer-events-none absolute inset-0 rounded-xl bg-black/45 transition-opacity duration-200"
        style={{ opacity: showChrome ? 1 : 0 }}
      />

      <div className="relative flex h-9 items-center justify-center gap-0.5 pt-1">
        {showChrome && (
          <>
            <ToolButton title="上一首" onClick={() => sendCommand("prev")}>
              <RiSkipBackFill size={16} />
            </ToolButton>
            <ToolButton title={isPlaying ? "暂停" : "播放"} onClick={() => sendCommand("togglePlay")}>
              {isPlaying ? <RiPauseFill size={18} /> : <RiPlayFill size={18} />}
            </ToolButton>
            <ToolButton title="下一首" onClick={() => sendCommand("next")}>
              <RiSkipForwardFill size={16} />
            </ToolButton>
            <span className="mx-1 h-4 w-px bg-white/25" />
            <ToolButton title="缩小字号" onClick={() => changeFontSize(-FONT_SIZE_STEP)}>
              <span className="text-xs font-semibold">A-</span>
            </ToolButton>
            <ToolButton title="放大字号" onClick={() => changeFontSize(FONT_SIZE_STEP)}>
              <span className="text-sm font-semibold">A+</span>
            </ToolButton>
            <ToolButton
              title={`颜色：${color.name}`}
              onClick={() => void update({ colorPreset: nextColorPreset(colorPreset) })}
            >
              <RiPaletteLine size={16} style={{ color: color.played }} />
            </ToolButton>
            <ToolButton
              title={showTranslation ? "隐藏翻译" : "显示翻译"}
              active={showTranslation}
              onClick={() => void update({ showTranslation: !showTranslation })}
            >
              <span className={clsx("text-sm font-semibold", !showTranslation && "line-through opacity-70")}>译</span>
            </ToolButton>
            <span className="mx-1 h-4 w-px bg-white/25" />
            <ToolButton title="锁定" onClick={() => void update({ locked: true })}>
              <RiLockLine size={16} />
            </ToolButton>
            <ToolButton title="关闭桌面歌词" onClick={() => void window.electron.toggleDesktopLyrics()}>
              <RiCloseLine size={18} />
            </ToolButton>
          </>
        )}
        {locked && hovered && (
          <ToolButton
            title="解锁桌面歌词"
            onMouseEnter={() => window.electron.setDesktopLyricsIgnoreMouse(false)}
            onMouseLeave={() => window.electron.setDesktopLyricsIgnoreMouse(true)}
            onClick={() => void update({ locked: false })}
          >
            <span className="flex items-center gap-1 rounded-md bg-black/45 px-2 py-0.5">
              <RiLockUnlockLine size={16} />
              <span className="text-xs">解锁</span>
            </span>
          </ToolButton>
        )}
      </div>

      <div className="relative flex h-[calc(100%-36px)] flex-col items-center justify-center px-6 pb-3">
        <div
          ref={main.containerRef}
          className="w-full overflow-hidden text-center font-bold text-ellipsis whitespace-nowrap"
          style={{ fontSize: main.fitted, lineHeight: 1.4 }}
        >
          <span
            key={`${content?.playId ?? ""}-${activeIndex}`}
            ref={node => {
              main.measureRef.current = node;
              progressElRef.current = node;
            }}
            className="inline-block max-w-full overflow-hidden align-top text-ellipsis"
            style={{
              backgroundImage: `linear-gradient(to right, ${color.played} calc(var(--p, 0) * 100%), ${color.base} calc(var(--p, 0) * 100%))`,
              WebkitBackgroundClip: "text",
              backgroundClip: "text",
              color: "transparent",
              filter: textShadow,
              animation: "desktop-lyrics-in 240ms ease-out",
            }}
          >
            {mainText}
          </span>
        </div>
        <div
          ref={sub.containerRef}
          className="w-full overflow-hidden text-center text-ellipsis whitespace-nowrap"
          style={{ fontSize: sub.fitted, lineHeight: 1.4, minHeight: `${Math.round(fontSize * 0.7 * 1.4)}px` }}
        >
          <span
            ref={sub.measureRef}
            className={clsx(
              "inline-block max-w-full overflow-hidden align-top text-ellipsis",
              isSubTranslation ? "font-semibold" : "font-medium",
            )}
            style={{ color: isSubTranslation ? color.base : "rgba(255,255,255,0.6)", filter: textShadow }}
          >
            {subText}
          </span>
        </div>
      </div>

      {showChrome && (
        <>
          <div
            {...{ [NO_DRAG_ATTR]: "" }}
            className="absolute inset-y-0 left-0 w-2 cursor-ew-resize"
            {...handlers("resize-left")}
          />
          <div
            {...{ [NO_DRAG_ATTR]: "" }}
            className="absolute inset-y-0 right-0 w-2 cursor-ew-resize"
            {...handlers("resize-right")}
          />
        </>
      )}
    </div>
  );
};

export default DesktopLyrics;
