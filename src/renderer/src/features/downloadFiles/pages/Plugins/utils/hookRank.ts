import type {
  DownloadPluginDescriptor,
  DownloadPluginHookName,
} from '../../../../../../../main/utils/downloadPlugins/types';
import { applyPluginOrder } from './pluginList';

/** 支持的下载插件钩子名称 */
export const PLUGIN_HOOK_NAMES: DownloadPluginHookName[] = [
  'beforeCreate',
  'beforeFinalize',
  'afterComplete',
  'onError',
];

/** 钩子排序解析参数 */
export interface ResolveHookRankOptions {
  /** 全部插件 */
  plugins: readonly DownloadPluginDescriptor[];
  /** 目标钩子 */
  hook: DownloadPluginHookName;
  /** 当前钩子排序覆盖 */
  hookRank?: readonly string[];
  /** 全局插件顺序 */
  globalOrder?: readonly string[];
}

/** 钩子排序解析结果 */
export interface HookRankResolution {
  /** 启用且适用于钩子的插件，按钩子前缀后全局顺序排列 */
  plugins: DownloadPluginDescriptor[];
  /** 已显式写入钩子排序的插件标识 */
  rankedIds: Set<string>;
}

/**
 * 判断值是否为合法钩子名称
 * @param value 待判断值
 * @returns 是否为钩子名称
 */
export const isPluginHookName = (
  value: string,
): value is DownloadPluginHookName =>
  PLUGIN_HOOK_NAMES.includes(value as DownloadPluginHookName);

/**
 * 判断插件是否启用且适用于目标钩子
 * @param plugin 插件描述
 * @param hook 钩子名称
 * @returns 是否适用
 */
export const isPluginApplicableToHook = (
  plugin: DownloadPluginDescriptor,
  hook: DownloadPluginHookName,
): boolean => plugin.enabled && plugin.manifest.hooks.includes(hook);

/**
 * 解析钩子适用的插件顺序
 * 先应用钩子前缀，未列出的插件回退到全局顺序
 * @param options 解析参数
 * @returns 排序后的插件与已排序标识
 */
export const resolveHookRankPlugins = ({
  plugins,
  hook,
  hookRank,
  globalOrder,
}: ResolveHookRankOptions): HookRankResolution => {
  const applicable = plugins.filter((plugin) =>
    isPluginApplicableToHook(plugin, hook),
  );
  const applicableIds = new Set(
    applicable.map((plugin) => plugin.manifest.id),
  );
  const rankedIds = new Set(
    (hookRank ?? []).filter((id) => applicableIds.has(id)),
  );
  const remainder = (globalOrder ?? []).filter(
    (id) => !rankedIds.has(id),
  );
  const preferred = [...rankedIds, ...remainder];
  return {
    plugins: applyPluginOrder(applicable, preferred),
    rankedIds,
  };
};

/**
 * 按草稿顺序排列插件，草稿未包含的插件追加在后
 * @param plugins 已排序插件
 * @param draftOrder 草稿顺序
 * @returns 草稿顺序下的插件
 */
export const applyDraftOrder = (
  plugins: readonly DownloadPluginDescriptor[],
  draftOrder: readonly string[] | null,
): DownloadPluginDescriptor[] => {
  if (!draftOrder) {
    return [...plugins];
  }
  const index = new Map(draftOrder.map((id, position) => [id, position]));
  return [...plugins].sort((left, right) => {
    const leftIndex = index.get(left.manifest.id);
    const rightIndex = index.get(right.manifest.id);
    if (leftIndex === undefined && rightIndex === undefined) {
      return 0;
    }
    if (leftIndex === undefined) {
      return 1;
    }
    if (rightIndex === undefined) {
      return -1;
    }
    return leftIndex - rightIndex;
  });
};

/**
 * 比较两个标识顺序是否一致
 * @param left 左侧顺序
 * @param right 右侧顺序
 * @returns 是否一致
 */
export const areIdOrdersEqual = (
  left: readonly string[],
  right: readonly string[],
): boolean =>
  left.length === right.length &&
  left.every((id, index) => id === right[index]);

/**
 * 在标识顺序中移动指定插件
 * @param ids 当前顺序
 * @param pluginId 插件标识
 * @param direction 移动方向
 * @returns 移动后的顺序，无法移动时返回 null
 */
export const moveIdInOrder = (
  ids: readonly string[],
  pluginId: string,
  direction: -1 | 1,
): string[] | null => {
  const index = ids.indexOf(pluginId);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= ids.length) {
    return null;
  }
  const next = [...ids];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
};
