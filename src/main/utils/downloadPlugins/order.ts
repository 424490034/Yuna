import type {
  DownloadPluginHookName,
  DownloadPluginManifest,
} from './manifestTypes';
import type {
  DownloadPluginHookRanks,
  DownloadPluginOrderSettings,
} from './orderTypes';

/** 合法钩子名称集合 */
export const DOWNLOAD_PLUGIN_HOOK_NAMES: DownloadPluginHookName[] = [
  'beforeCreate',
  'beforeFinalize',
  'afterComplete',
  'onError',
];

/** 排序用的插件字段 */
export interface PluginOrderFields {
  /** 插件标识 */
  id: string;
  /** 插件名称 */
  name: string;
  /** 是否内置 */
  builtin?: boolean;
}

/**
 * 判断是否为合法钩子名称
 * @param value 待判断值
 * @returns 是否为钩子名称
 */
export const isDownloadPluginHookName = (
  value: unknown,
): value is DownloadPluginHookName =>
  typeof value === 'string' &&
  DOWNLOAD_PLUGIN_HOOK_NAMES.includes(value as DownloadPluginHookName);

/**
 * 归一化插件标识列表
 * @param value 原始值
 * @returns 去空白、去重后的标识列表
 */
export const normalizePluginIdList = (value: unknown): string[] => {
  if (!Array.isArray(value)) {
    return [];
  }
  const seen = new Set<string>();
  const result: string[] = [];
  value.forEach((item) => {
    if (typeof item !== 'string') {
      return;
    }
    const id = item.trim();
    if (!id || seen.has(id)) {
      return;
    }
    seen.add(id);
    result.push(id);
  });
  return result;
};

/**
 * 归一化按钩子的排序覆盖
 * @param value 原始值
 * @returns 合法排序覆盖集合
 */
export const normalizeHookRanks = (
  value: unknown,
): DownloadPluginHookRanks => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }
  const result: DownloadPluginHookRanks = {};
  Object.entries(value as Record<string, unknown>).forEach(([hook, value]) => {
    if (!isDownloadPluginHookName(hook)) {
      return;
    }
    const ids = normalizePluginIdList(value);
    if (ids.length > 0) {
      result[hook] = ids;
    }
  });
  return result;
};

/**
 * 比较插件默认顺序：内置优先，其次名称，最后标识
 * @param left 左值
 * @param right 右值
 * @returns 排序差值
 */
export const comparePluginDefaultOrder = (
  left: PluginOrderFields,
  right: PluginOrderFields,
): number => {
  const leftBuiltin = left.builtin ? 1 : 0;
  const rightBuiltin = right.builtin ? 1 : 0;
  if (leftBuiltin !== rightBuiltin) {
    return rightBuiltin - leftBuiltin;
  }
  const byName = left.name.localeCompare(right.name);
  return byName !== 0 ? byName : left.id.localeCompare(right.id);
};

/**
 * 解析插件完整顺序
 * 优先使用已保存顺序，未知标识忽略，剩余插件按默认规则追加
 * @param entries 已知插件
 * @param preferred 已保存顺序
 * @returns 插件标识顺序
 */
export const resolvePluginIdOrder = (
  entries: readonly PluginOrderFields[],
  preferred: readonly string[],
): string[] => {
  const known = new Map(entries.map((entry) => [entry.id, entry]));
  const seen = new Set<string>();
  const result: string[] = [];
  preferred.forEach((id) => {
    if (!known.has(id) || seen.has(id)) {
      return;
    }
    seen.add(id);
    result.push(id);
  });
  const remaining = entries
    .filter((entry) => !seen.has(entry.id))
    .sort(comparePluginDefaultOrder)
    .map((entry) => entry.id);
  return result.concat(remaining);
};

/**
 * 按标识顺序稳定排序
 * @param entries 待排序项
 * @param order 标识顺序
 * @returns 排序后的条目
 */
export const sortByPluginOrder = <T extends { id: string }>(
  entries: readonly T[],
  order: readonly string[],
): T[] => {
  const index = new Map(order.map((id, position) => [id, position]));
  return [...entries].sort((left, right) => {
    const leftIndex = index.get(left.id);
    const rightIndex = index.get(right.id);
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
 * 构造插件排序设置
 * @param entries 已知插件
 * @param order 已保存顺序
 * @param hookRanks 按钩子排序覆盖
 * @returns 排序设置
 */
export const buildOrderSettings = (
  entries: readonly PluginOrderFields[],
  order: readonly string[],
  hookRanks: DownloadPluginHookRanks,
): DownloadPluginOrderSettings => {
  const completeOrder = resolvePluginIdOrder(entries, order);
  const known = new Set(entries.map((entry) => entry.id));
  const knownRanks: DownloadPluginHookRanks = {};
  Object.entries(hookRanks).forEach(([hook, ids]) => {
    const filtered = ids.filter((id) => known.has(id));
    if (filtered.length > 0) {
      knownRanks[hook as DownloadPluginHookName] = filtered;
    }
  });
  const hasKnownOrder = order.some((id) => known.has(id));
  return {
    order: completeOrder,
    hookRanks: knownRanks,
    customized: hasKnownOrder || Object.keys(knownRanks).length > 0,
  };
};

/**
 * 从清单读取排序字段
 * @param manifest 插件清单
 * @returns 排序字段
 */
export const toPluginOrderFields = (
  manifest: DownloadPluginManifest,
): PluginOrderFields => ({
  id: manifest.id,
  name: manifest.name,
  builtin: manifest.builtin,
});
