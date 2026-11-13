import type {
  DownloadPluginPersistedState,
  DownloadPluginStore,
} from '../../types';

/** 内存存储 */
export interface MemoryDownloadPluginStore extends DownloadPluginStore {
  /** 当前状态 */
  state: DownloadPluginPersistedState;
}

/**
 * 创建内存存储
 * @param initial 初始状态
 * @returns 内存存储
 */
export const createMemoryDownloadPluginStore = (
  initial?: DownloadPluginPersistedState,
): MemoryDownloadPluginStore => {
  let state: DownloadPluginPersistedState = initial
    ? structuredClone(initial)
    : { version: 1, plugins: {} };
  return {
    get state(): DownloadPluginPersistedState {
      return structuredClone(state);
    },
    load(): DownloadPluginPersistedState {
      return structuredClone(state);
    },
    save(next: DownloadPluginPersistedState): void {
      state = structuredClone(next);
    },
  };
};
