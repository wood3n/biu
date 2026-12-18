import type { PersistStorage, StorageValue } from "zustand/middleware";

import { shallow } from "zustand/shallow";

/**
 * 基于 localStorage 的延迟写入 persist storage。
 *
 * 默认的 createJSONStorage 在每次 set 时都会同步 JSON.stringify + localStorage.setItem，
 * 对体积较大的状态（如播放队列）代价明显。这里：
 * - 持久化字段浅比较未变化时跳过写入（如仅切换 isPlaying）；
 * - 短时间内的连续写入合并为一次；
 * - 页面关闭前（pagehide / beforeunload）立即落盘。
 */
export function createDeferredLocalStorage<S>(delay = 500): PersistStorage<S> {
  const pending = new Map<string, StorageValue<S>>();
  const lastState = new Map<string, S>();
  let timer: number | undefined;

  const flush = () => {
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timer = undefined;
    }
    pending.forEach((value, name) => {
      try {
        localStorage.setItem(name, JSON.stringify(value));
      } catch {
        // 存储空间不足等异常时忽略，下次变更会再次尝试
      }
    });
    pending.clear();
  };

  window.addEventListener("pagehide", flush);
  window.addEventListener("beforeunload", flush);

  return {
    getItem: name => {
      const str = localStorage.getItem(name);
      if (!str) return null;
      try {
        const value = JSON.parse(str) as StorageValue<S>;
        lastState.set(name, value.state);
        return value;
      } catch {
        return null;
      }
    },
    setItem: (name, value) => {
      const prev = lastState.get(name);
      if (prev !== undefined && shallow(prev, value.state)) return;
      lastState.set(name, value.state);
      pending.set(name, value);
      if (timer === undefined) {
        timer = window.setTimeout(flush, delay);
      }
    },
    removeItem: name => {
      pending.delete(name);
      lastState.delete(name);
      localStorage.removeItem(name);
    },
  };
}
