import type { DownloadPluginHookName } from './manifestTypes';

/** 按钩子排序覆盖集合 */
export type DownloadPluginHookRanks = Partial<
  Record<DownloadPluginHookName, string[]>
>;

/** 插件排序设置 */
export interface DownloadPluginOrderSettings {
  /** 已知插件的完整顺序 */
  order: string[];
  /** 按钩子的排序覆盖 */
  hookRanks: DownloadPluginHookRanks;
  /** 是否已自定义排序 */
  customized: boolean;
}
