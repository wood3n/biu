import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import {
  RiCloseLine,
  RiForward5Fill,
  RiLockLine,
  RiLockUnlockLine,
  RiPauseFill,
  RiPlayFill,
  RiReplay5Fill,
  RiSettings3Line,
  RiSkipBackFill,
  RiSkipForwardFill,
} from "@remixicon/react";
import clsx from "classnames";

import { getPlayModeList, SEEK_STEP } from "@/common/constants/audio";
import { getColorPreset } from "@/common/constants/desktop-lyrics";
import { createTranslationLookup, findActiveLyricIndex, getLyricSweep } from "@/common/utils/lyrics";
import { useDesktopLyrics } from "@/store/desktop-lyrics";

import { useLyricsReceiver } from "./use-lyrics-receiver";
import { useTransparentWindow } from "./use-transparent-window";
import { NO_DRAG_ATTR, useWindowDrag } from "./use-window-drag";

const PLAY_MODE_LIST = getPlayModeList(16);
/** 锁定状态下鼠标静止多久后隐藏解锁按钮 */
const LOCKED_HOVER_TIMEOUT = 1500;
/** 长句自动缩小字号的下限比例 */
const MIN_FIT_RATIO = 0.6;
/** 卡拉OK高亮边缘的羽化宽度，相对字号的比例 */
const SWEEP_FEATHER_RATIO = 0.35;

/** 换行动画：新句从第二行位置升上来，旧句向上淡出，第二行随后浮现 */
const LINE_ANIMATION_CSS = `
@keyframes desktop-lyrics-main-in {
  from { opacity: 0; transform: translateY(55%) scale(0.8); }
  to { opacity: 1; transform: none; }
}
@keyframes desktop-lyrics-main-out {
  from { opacity: 1; transform: none; }
  to { opacity: 0; transform: translateY(-45%) scale(0.92); }
}
@keyframes desktop-lyrics-sub-in {
  from { opacity: 0; transform: translateY(60%); }
  to { opacity: 1; transform: none; }
}
@media (prefers-reduced-motion: reduce) {
  .desktop-lyrics-animated { animation: none !important; }
}
`;
const LINE_EASING = "cubic-bezier(0.22, 1, 0.36, 1)";

const textShadow = "drop-shadow(0 0 1px rgba(0,0,0,0.9)) drop-shadow(0 2px 4px rgba(0,0,0,0.55))";

interface LeavingLine {
  key: string;
  text: string;
  size: number;
}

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
  const { content, isPlaying, durationMs, playMode, sendCommand, getCurrentTime, progressListenerRef } =
    useLyricsReceiver();
  const { handlers } = useWindowDrag(!locked);

  const [hovered, setHovered] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const activeIndexRef = useRef(-1);
  const progressElRef = useRef<HTMLSpanElement | null>(null);
  const hoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => init(), [init]);

  const lyrics = useMemo(() => content?.lyrics ?? [], [content]);
  const findTranslation = useMemo(() => createTranslationLookup(content?.translatedLyrics ?? []), [content]);
  const color = getColorPreset(colorPreset);

  /** 高亮羽化宽度（px），由渲染时的字号决定，供逐帧计算使用 */
  const featherRef = useRef(0);

  /** 计算当前行与扫描位置：位置（px）直接写入 CSS 变量，避免逐帧触发 React 渲染 */
  const tick = useCallback(() => {
    const ms = getCurrentTime() * 1000 + (content?.offset ?? 0);
    // 第一句开始前视为 -1，显示曲名
    const index = lyrics.length && ms >= lyrics[0].time ? findActiveLyricIndex(lyrics, ms) : -1;

    if (index !== activeIndexRef.current) {
      activeIndexRef.current = index;
      setActiveIndex(index);
    }

    const el = progressElRef.current;
    if (!el) return;
    const width = el.offsetWidth;
    let x = 0;
    if (index >= 0 && width > 0) {
      const { wordIndex, progress } = getLyricSweep(lyrics, index, ms, durationMs);
      // 逐字歌词按每个字的实际位置扫描；字元素与 words 一一对应
      const wordEl = wordIndex >= 0 ? (el.children[wordIndex] as HTMLElement | undefined) : undefined;
      x = wordEl ? wordEl.offsetLeft + wordEl.offsetWidth * progress : width * progress;
    }
    // 线性映射到 [-F, width + F]，使起点完全未唱、终点完全唱完，且羽化过渡连续
    const feather = featherRef.current;
    const pos = width > 0 ? (Math.min(width, Math.max(0, x)) / width) * (width + feather * 2) - feather : -feather;
    el.style.setProperty("--x", `${pos.toFixed(1)}px`);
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
  const translation = activeLine && showTranslation ? findTranslation(activeLine.time) : undefined;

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
  const activeWords = activeLine?.words;
  const feather = Math.max(4, Math.round(main.fitted * SWEEP_FEATHER_RATIO));
  featherRef.current = feather;

  const playId = content?.playId ?? "";
  const mainKey = `${playId}-${activeIndex}`;
  const lastMainRef = useRef<(LeavingLine & { playId: string; index: number }) | null>(null);
  const [leaving, setLeaving] = useState<LeavingLine | null>(null);

  // 同一首歌内换行时保留旧句做淡出动画；切歌时直接替换
  useLayoutEffect(() => {
    const last = lastMainRef.current;
    if (last && last.key !== mainKey && last.playId === playId && last.index >= 0) {
      setLeaving({ key: last.key, text: last.text, size: last.size });
    } else {
      setLeaving(null);
    }
  }, [mainKey, playId]);

  useLayoutEffect(() => {
    lastMainRef.current = { key: mainKey, playId, index: activeIndex, text: mainText, size: main.fitted };
  });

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

  // 双击歌词区域打开主窗口的全屏播放页；按钮与调宽手柄除外
  const handleDoubleClick = (e: React.MouseEvent<HTMLElement>) => {
    if ((e.target as HTMLElement).closest(`[${NO_DRAG_ATTR}]`)) return;
    window.electron.openFullScreenPlayerFromDesktopLyrics();
  };

  const playModeItem = PLAY_MODE_LIST.find(item => item.value === playMode) ?? PLAY_MODE_LIST[0];

  const showChrome = hovered && !locked;

  return (
    <div
      className={clsx("relative h-screen w-screen overflow-hidden select-none", !locked && "cursor-move")}
      onMouseEnter={handleMouseMove}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      onDoubleClick={handleDoubleClick}
      {...handlers("move")}
    >
      <style>{LINE_ANIMATION_CSS}</style>

      <div
        className="pointer-events-none absolute inset-0 rounded-xl bg-black/45 transition-opacity duration-200"
        style={{ opacity: showChrome ? 1 : 0 }}
      />

      <div className="relative flex h-9 items-center justify-center gap-0.5 pt-1">
        {showChrome && (
          <>
            <ToolButton title={`后退 ${SEEK_STEP} 秒`} onClick={() => sendCommand("seekBackward")}>
              <RiReplay5Fill size={16} />
            </ToolButton>
            <ToolButton title="上一首" onClick={() => sendCommand("prev")}>
              <RiSkipBackFill size={16} />
            </ToolButton>
            <ToolButton title={isPlaying ? "暂停" : "播放"} onClick={() => sendCommand("togglePlay")}>
              {isPlaying ? <RiPauseFill size={18} /> : <RiPlayFill size={18} />}
            </ToolButton>
            <ToolButton title="下一首" onClick={() => sendCommand("next")}>
              <RiSkipForwardFill size={16} />
            </ToolButton>
            <ToolButton title={`快进 ${SEEK_STEP} 秒`} onClick={() => sendCommand("seekForward")}>
              <RiForward5Fill size={16} />
            </ToolButton>
            <span className="mx-1 h-4 w-px bg-white/25" />
            <ToolButton title={playModeItem.desc} onClick={() => sendCommand("togglePlayMode")}>
              {playModeItem.icon}
            </ToolButton>
            <span className="mx-1 h-4 w-px bg-white/25" />
            <ToolButton title="桌面歌词设置" onClick={() => window.electron.openDesktopLyricsSettings()}>
              <RiSettings3Line size={16} />
            </ToolButton>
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
          className="relative w-full text-center font-bold whitespace-nowrap"
          style={{ fontSize: main.fitted, lineHeight: 1.4 }}
        >
          {leaving && (
            <span
              key={leaving.key}
              aria-hidden
              className="desktop-lyrics-animated pointer-events-none absolute inset-x-0 top-0 truncate"
              style={{
                fontSize: leaving.size,
                color: color.played,
                filter: textShadow,
                animation: `desktop-lyrics-main-out 420ms ${LINE_EASING} forwards`,
              }}
              onAnimationEnd={() => setLeaving(null)}
            >
              {leaving.text}
            </span>
          )}
          <span
            key={mainKey}
            ref={node => {
              main.measureRef.current = node;
              progressElRef.current = node;
            }}
            className="desktop-lyrics-animated relative inline-block max-w-full overflow-hidden align-top text-ellipsis"
            style={{
              backgroundImage: `linear-gradient(to right, ${color.played} calc(var(--x, -9999px) - ${feather}px), ${color.base} calc(var(--x, -9999px) + ${feather}px))`,
              WebkitBackgroundClip: "text",
              backgroundClip: "text",
              color: "transparent",
              filter: textShadow,
              animation: `desktop-lyrics-main-in 460ms ${LINE_EASING}`,
            }}
          >
            {activeWords?.length ? activeWords.map((word, i) => <span key={i}>{word.text}</span>) : mainText}
          </span>
        </div>
        <div
          ref={sub.containerRef}
          className="w-full text-center whitespace-nowrap"
          style={{ fontSize: sub.fitted, lineHeight: 1.4, minHeight: `${Math.round(fontSize * 0.7 * 1.4)}px` }}
        >
          <span
            key={`${mainKey}-${subText}`}
            ref={sub.measureRef}
            className={clsx(
              "desktop-lyrics-animated inline-block max-w-full overflow-hidden align-top text-ellipsis",
              isSubTranslation ? "font-semibold" : "font-medium",
            )}
            style={{
              color: isSubTranslation ? color.base : "rgba(255,255,255,0.6)",
              filter: textShadow,
              animation: `desktop-lyrics-sub-in 460ms ${LINE_EASING} 90ms both`,
            }}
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
