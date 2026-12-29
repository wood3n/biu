import { useEffect } from "react";

/** 去掉 html/body/#root 的背景，让透明窗口只显示歌词 */
export const useTransparentWindow = () => {
  useEffect(() => {
    const targets = [document.documentElement, document.body, document.querySelector<HTMLElement>("#root")].filter(
      (el): el is HTMLElement => Boolean(el),
    );

    targets.forEach(el => {
      el.style.background = "transparent";
      el.style.overflow = "hidden";
    });
    document.body.style.margin = "0";

    return () => {
      targets.forEach(el => {
        el.style.removeProperty("background");
        el.style.removeProperty("overflow");
      });
      document.body.style.removeProperty("margin");
    };
  }, []);
};
