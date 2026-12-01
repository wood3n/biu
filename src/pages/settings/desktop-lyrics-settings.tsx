import { useEffect, useState } from "react";

import { Button, Divider, Slider, Switch } from "@heroui/react";
import { RiCheckLine } from "@remixicon/react";
import clsx from "classnames";
import { useShallow } from "zustand/react/shallow";

import { DESKTOP_LYRICS_COLOR_OPTIONS, getColorPreset } from "@/common/constants/desktop-lyrics";
import { useDesktopLyrics } from "@/store/desktop-lyrics";
import { DESKTOP_LYRICS_MAX_FONT_SIZE, DESKTOP_LYRICS_MIN_FONT_SIZE } from "@shared/settings/desktop-lyrics";

const SettingRow = ({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) => (
  <div className="flex w-full items-center justify-between">
    <div className="mr-6 space-y-1">
      <div className="text-medium font-medium">{title}</div>
      {description && <div className="text-sm text-zinc-500">{description}</div>}
    </div>
    {children}
  </div>
);

const DesktopLyricsSettings = () => {
  const { visible, locked, fontSize, colorPreset, showTranslation, hideOnFullScreen, toggle, update } =
    useDesktopLyrics(
      useShallow(s => ({
        visible: s.visible,
        locked: s.locked,
        fontSize: s.fontSize,
        colorPreset: s.colorPreset,
        showTranslation: s.showTranslation,
        hideOnFullScreen: s.hideOnFullScreen,
        toggle: s.toggle,
        update: s.update,
      })),
    );

  // 拖动滑块时只更新本地值，松手后再通知主进程调整窗口
  const [draftFontSize, setDraftFontSize] = useState(fontSize);
  useEffect(() => setDraftFontSize(fontSize), [fontSize]);

  const color = getColorPreset(colorPreset);

  return (
    <div className="space-y-6">
      <SettingRow title="显示桌面歌词" description="也可以通过播放栏「词」按钮、托盘菜单或快捷键开关">
        <Switch disableAnimation isSelected={visible} onValueChange={() => void toggle()} />
      </SettingRow>
      <SettingRow title="锁定" description="锁定后鼠标可穿透歌词窗口，悬停时显示解锁按钮">
        <Switch disableAnimation isSelected={locked} onValueChange={v => void update({ locked: v })} />
      </SettingRow>
      <SettingRow title="全屏时隐藏" description="其他应用或 Biu 窗口全屏时自动隐藏，退出全屏后恢复">
        <Switch
          disableAnimation
          isSelected={hideOnFullScreen}
          onValueChange={v => void update({ hideOnFullScreen: v })}
        />
      </SettingRow>

      <Divider />

      <SettingRow title="字号">
        <div className="w-[360px]">
          <Slider
            showTooltip={false}
            size="sm"
            aria-label="桌面歌词字号"
            endContent={<span className="w-10 text-right">{draftFontSize}px</span>}
            value={draftFontSize}
            minValue={DESKTOP_LYRICS_MIN_FONT_SIZE}
            maxValue={DESKTOP_LYRICS_MAX_FONT_SIZE}
            step={2}
            onChange={v => setDraftFontSize(Number(v))}
            onChangeEnd={v => void update({ fontSize: Number(v) })}
            classNames={{ thumb: "after:hidden" }}
          />
        </div>
      </SettingRow>
      <SettingRow title="颜色" description={`已唱部分的颜色：${color.name}`}>
        <div className="flex items-center gap-2">
          {DESKTOP_LYRICS_COLOR_OPTIONS.map(option => (
            <Button
              key={option.key}
              isIconOnly
              size="sm"
              radius="full"
              aria-label={option.name}
              title={option.name}
              onPress={() => void update({ colorPreset: option.key })}
              className={clsx(
                "border-2",
                option.key === colorPreset ? "border-foreground" : "border-transparent",
                option.key === "white" && "ring-1 ring-zinc-400",
              )}
              style={{ background: option.played }}
            >
              {option.key === colorPreset && (
                <RiCheckLine size={16} className={option.key === "white" ? "text-black" : "text-white"} />
              )}
            </Button>
          ))}
        </div>
      </SettingRow>
      <SettingRow title="显示翻译" description="有翻译时第二行显示翻译，否则显示下一句">
        <Switch
          disableAnimation
          isSelected={showTranslation}
          onValueChange={v => void update({ showTranslation: v })}
        />
      </SettingRow>

      <div className="rounded-medium flex justify-center bg-zinc-800 px-6 py-5">
        <span
          className="font-bold"
          style={{
            fontSize: Math.min(draftFontSize, 40),
            backgroundImage: `linear-gradient(to right, ${color.played} 50%, ${color.base} 50%)`,
            WebkitBackgroundClip: "text",
            backgroundClip: "text",
            color: "transparent",
          }}
        >
          桌面歌词预览 Lyrics
        </span>
      </div>
    </div>
  );
};

export default DesktopLyricsSettings;
