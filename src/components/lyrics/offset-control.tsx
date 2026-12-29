import { useCallback, useState } from "react";

import { Popover, PopoverContent, PopoverTrigger, Slider } from "@heroui/react";
import { RiResetLeftLine, RiSlowDownLine, RiSpeedUpLine, RiTimeLine } from "@remixicon/react";
import clsx from "classnames";

import IconButton from "../icon-button";
import { getSliderRange, LYRICS_OFFSET_LIMIT, LYRICS_OFFSET_STEP, normalizeLyricsOffset } from "./offset";

/** 微调按钮每次调整量（毫秒） */
const NUDGE_MS = 100;

const formatSeconds = (ms: number) => `${ms > 0 ? "+" : ms < 0 ? "-" : ""}${(Math.abs(ms) / 1000).toFixed(2)}s`;

interface OffsetControlProps {
  value: number;
  onChange: (next: number) => void;
  onOpenChange?: (open: boolean) => void;
}

const nudgeClass = "bg-foreground/10 text-foreground hover:bg-foreground/20 min-w-0 rounded-full";

const OffsetControl = ({ value, onChange, onOpenChange }: OffsetControlProps) => {
  const [open, setOpen] = useState(false);
  // 打开时确定滑块范围，拖动中只扩不缩，避免范围变化导致滑块跳动
  const [baseRange, setBaseRange] = useState(() => getSliderRange(value));
  const sliderRange = Math.max(baseRange, getSliderRange(value));
  const isAdjusted = value !== 0;

  const handleOpenChange = useCallback(
    (next: boolean) => {
      if (next) setBaseRange(getSliderRange(value));
      setOpen(next);
      onOpenChange?.(next);
    },
    [onOpenChange, value],
  );

  const nudge = (delta: number) => onChange(normalizeLyricsOffset(value + delta));

  return (
    <Popover
      placement="left"
      showArrow={false}
      shouldCloseOnBlur={false}
      disableAnimation
      offset={8}
      isOpen={open}
      onOpenChange={handleOpenChange}
    >
      <PopoverTrigger>
        <IconButton
          size="sm"
          variant="light"
          aria-label="歌词偏移"
          className="bg-foreground/20 text-foreground hover:bg-foreground/30 relative min-w-0 overflow-visible rounded-full text-xs font-semibold"
        >
          <RiTimeLine size={16} />
          {/* 本曲已调整偏移时显示圆点 */}
          {isAdjusted && <span className="bg-primary absolute top-0 right-0 h-2 w-2 rounded-full" />}
        </IconButton>
      </PopoverTrigger>
      <PopoverContent className="px-3 py-3">
        <div className="flex w-56 flex-col items-center gap-3">
          <div className="flex w-full items-center justify-between">
            <IconButton
              aria-label="歌词延后"
              tooltip="-0.1s"
              className={nudgeClass}
              isDisabled={value <= -LYRICS_OFFSET_LIMIT}
              onPress={() => nudge(-NUDGE_MS)}
            >
              <RiSlowDownLine size={16} />
            </IconButton>
            <div className="flex items-center gap-1">
              <span
                className={clsx(
                  "font-mono text-sm font-bold tabular-nums",
                  isAdjusted ? "text-primary" : "text-foreground/60",
                )}
              >
                {formatSeconds(value)}
              </span>
              <IconButton
                aria-label="重置偏移"
                className={clsx("h-6 w-6 min-w-0", !isAdjusted && "invisible")}
                onPress={() => onChange(0)}
              >
                <RiResetLeftLine size={14} />
              </IconButton>
            </div>
            <IconButton
              aria-label="歌词提前"
              tooltip="+0.1s"
              className={nudgeClass}
              isDisabled={value >= LYRICS_OFFSET_LIMIT}
              onPress={() => nudge(NUDGE_MS)}
            >
              <RiSpeedUpLine size={16} />
            </IconButton>
          </div>
          <Slider
            aria-label="歌词偏移"
            minValue={-sliderRange}
            maxValue={sliderRange}
            step={LYRICS_OFFSET_STEP}
            value={value}
            fillOffset={0}
            marks={[{ value: 0, label: "" }]}
            onChange={v => onChange(v as number)}
            size="sm"
            color="primary"
            className="w-full"
            classNames={{ thumb: "after:hidden" }}
          />
        </div>
      </PopoverContent>
    </Popover>
  );
};

export default OffsetControl;
