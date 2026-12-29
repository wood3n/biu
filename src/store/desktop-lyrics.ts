import { omit } from "es-toolkit";
import { create } from "zustand";

import { defaultDesktopLyricsSettings } from "@shared/settings/desktop-lyrics";

interface State extends DesktopLyricsState {
  /** 是否已从主进程拿到真实状态 */
  ready: boolean;
}

interface Action {
  /** 拉取一次状态并订阅主进程推送，返回取消订阅函数 */
  init: () => VoidFunction;
  toggle: () => Promise<void>;
  update: (patch: DesktopLyricsConfigPatch) => Promise<void>;
}

const defaultState: DesktopLyricsState = omit(defaultDesktopLyricsSettings, ["bounds"]);

export const useDesktopLyrics = create<State & Action>(set => ({
  ...defaultState,
  ready: false,

  init: () => {
    void window.electron.getDesktopLyricsState().then(state => set({ ...state, ready: true }));
    return window.electron.onDesktopLyricsStateChange(state => set({ ...state, ready: true }));
  },

  toggle: async () => {
    const state = await window.electron.toggleDesktopLyrics();
    set({ ...state, ready: true });
  },

  update: async patch => {
    const state = await window.electron.updateDesktopLyricsConfig(patch);
    set({ ...state, ready: true });
  },
}));
