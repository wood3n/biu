import { useCallback, useRef } from "react";

import { DESKTOP_LYRICS_MIN_WIDTH } from "@shared/settings/desktop-lyrics";

type DragMode = "move" | "resize-left" | "resize-right";

interface DragStart {
  mode: DragMode;
  pointerId: number;
  screenX: number;
  screenY: number;
  winX: number;
  winY: number;
  winWidth: number;
}

/** 带有该属性的元素（按钮等）不触发拖动 */
export const NO_DRAG_ATTR = "data-no-drag";

/**
 * 透明窗口的拖动与左右边缘调宽。
 * 不使用 -webkit-app-region: drag，因为拖动区域收不到鼠标悬停事件，工具栏将无法显示。
 */
export function useWindowDrag(enabled: boolean) {
  const startRef = useRef<DragStart | null>(null);
  const rafRef = useRef<number | null>(null);
  const pendingRef = useRef<{ x?: number; y?: number; width?: number } | null>(null);

  const flush = useCallback(() => {
    rafRef.current = null;
    if (pendingRef.current) {
      window.electron.setDesktopLyricsBounds(pendingRef.current);
      pendingRef.current = null;
    }
  }, []);

  const schedule = useCallback(
    (bounds: { x?: number; y?: number; width?: number }) => {
      pendingRef.current = bounds;
      if (rafRef.current === null) {
        rafRef.current = requestAnimationFrame(flush);
      }
    },
    [flush],
  );

  const begin = useCallback(
    (mode: DragMode) => (e: React.PointerEvent<HTMLElement>) => {
      if (!enabled || e.button !== 0) return;
      if (mode === "move" && (e.target as HTMLElement).closest(`[${NO_DRAG_ATTR}]`)) return;
      // 调宽手柄位于拖动区域内，阻止冒泡以免被父级覆盖为移动
      if (mode !== "move") e.stopPropagation();

      e.currentTarget.setPointerCapture(e.pointerId);
      startRef.current = {
        mode,
        pointerId: e.pointerId,
        screenX: e.screenX,
        screenY: e.screenY,
        winX: window.screenX,
        winY: window.screenY,
        winWidth: window.outerWidth,
      };
    },
    [enabled],
  );

  const onPointerMove = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      const start = startRef.current;
      if (!start || start.pointerId !== e.pointerId) return;

      const dx = e.screenX - start.screenX;
      const dy = e.screenY - start.screenY;

      if (start.mode === "move") {
        schedule({ x: start.winX + dx, y: start.winY + dy });
      } else if (start.mode === "resize-right") {
        schedule({ width: Math.max(DESKTOP_LYRICS_MIN_WIDTH, start.winWidth + dx) });
      } else {
        const width = Math.max(DESKTOP_LYRICS_MIN_WIDTH, start.winWidth - dx);
        // 左边缘调整时保持右边缘不动
        schedule({ x: start.winX + start.winWidth - width, width });
      }
    },
    [schedule],
  );

  const end = useCallback((e: React.PointerEvent<HTMLElement>) => {
    const start = startRef.current;
    if (!start || start.pointerId !== e.pointerId) return;
    startRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  }, []);

  const handlers = (mode: DragMode) => ({
    onPointerDown: begin(mode),
    onPointerMove,
    onPointerUp: end,
    onPointerCancel: end,
  });

  return { handlers };
}
