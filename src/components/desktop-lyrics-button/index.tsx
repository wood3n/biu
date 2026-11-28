import clsx from "classnames";

import IconButton from "@/components/icon-button";
import { useDesktopLyrics } from "@/store/desktop-lyrics";

/** 播放栏中的桌面歌词开关，打开时高亮 */
const DesktopLyricsButton = () => {
  const visible = useDesktopLyrics(s => s.visible);
  const toggle = useDesktopLyrics(s => s.toggle);

  return (
    <IconButton
      tooltip={visible ? "关闭桌面歌词" : "打开桌面歌词"}
      aria-label="桌面歌词"
      aria-pressed={visible}
      onPress={() => void toggle()}
      className={clsx(visible && "text-primary")}
    >
      <span className="text-[15px] leading-none font-semibold">词</span>
    </IconButton>
  );
};

export default DesktopLyricsButton;
