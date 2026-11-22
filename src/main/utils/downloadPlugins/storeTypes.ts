import type { DownloadPluginLogEntry } from './capabilityTypes';
import type { DownloadPluginConfig } from './manifestTypes';
import type { DownloadPluginHookRanks } from './orderTypes';

/** 持久化插件状态 */
export interface DownloadPluginPersistedPlugin {
  /** 是否启用 */
  enabled: boolean;
  /** 插件配置 */
  config: DownloadPluginConfig;
  /** 插件键值存储 */
  storage: Record<string, string>;
  /** 插件日志 */
  logs: DownloadPluginLogEntry[];
}

/** 持久化状态 */
export interface DownloadPluginPersistedState {
  /** 状态版本 */
  version: 1;
  /** 插件状态集合 */
  plugins: Record<string, DownloadPluginPersistedPlugin>;
  /** 已保存的插件顺序 */
  order?: string[];
  /** 按钩子的排序覆盖 */
  hookRanks?: DownloadPluginHookRanks;
}

/** 插件存储接口 */
export interface DownloadPluginStore {
  /** 读取状态 */
  load(): DownloadPluginPersistedState;
  /** 写入状态 */
  save(state: DownloadPluginPersistedState): void;
}
