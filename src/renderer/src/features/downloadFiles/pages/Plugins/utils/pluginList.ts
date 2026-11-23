import type { DownloadPluginDescriptor } from '../../../../../../../main/utils/downloadPlugins/types';
import type { DownloadPluginDiagnosticsItem } from '../../../../../../../main/utils/downloadPlugins/external';

/** 插件搜索字段 */
export interface PluginSearchFields {
  /** 插件标识 */
  id: string;
  /** 插件名称 */
  name?: string;
  /** 插件描述 */
  description?: string;
  /** 插件标签 */
  tags?: readonly string[];
}

/** 插件排序字段 */
export interface PluginOrderFields {
  /** 插件标识 */
  id: string;
  /** 插件名称 */
  name: string;
  /** 是否内置 */
  builtin?: boolean;
}

/** 不可用插件条目 */
export interface UnavailablePluginEntry {
  /** 插件标识 */
  id: string;
  /** 插件名称 */
  name: string;
  /** 是否内置 */
  builtin: boolean;
  /** 失败原因 */
  error: string;
}
/** 搜索字段小写集合 */
const toSearchValues = (fields: PluginSearchFields): string[] =>
  [fields.id, fields.name, fields.description, ...(fields.tags ?? [])]
    .filter((value): value is string => typeof value === 'string')
    .map((value) => value.toLowerCase());

/**
 * 判断插件是否匹配搜索词
 * @param query 搜索词
 * @param fields 搜索字段
 * @returns 是否匹配
 */
export const matchesPluginSearch = (
  query: string,
  fields: PluginSearchFields,
): boolean => {
  const normalized = query.trim().toLowerCase();
  if (!normalized) {
    return true;
  }
  return toSearchValues(fields).some((value) => value.includes(normalized));
};

/**
 * 比较插件排序：内置优先，其次名称，最后标识
 * @param left 左值
 * @param right 右值
 * @returns 排序差值
 */
export const comparePluginOrder = (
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
 * 对插件列表执行稳定排序
 * @param plugins 插件列表
 * @returns 排序后的插件列表
 */
export const sortPluginDescriptors = (
  plugins: readonly DownloadPluginDescriptor[],
): DownloadPluginDescriptor[] =>
  [...plugins].sort((left, right) =>
    comparePluginOrder(left.manifest, right.manifest),
  );

/**
 * 按持久化顺序排列插件，未列出的插件按默认规则追加
 * @param plugins 插件列表
 * @param order 持久化顺序
 * @returns 排序后的插件列表
 */
export const applyPluginOrder = (
  plugins: readonly DownloadPluginDescriptor[],
  order: readonly string[] | undefined,
): DownloadPluginDescriptor[] => {
  if (!order || order.length === 0) {
    return sortPluginDescriptors(plugins);
  }
  const index = new Map(order.map((id, position) => [id, position]));
  return [...plugins].sort((left, right) => {
    const leftIndex = index.get(left.manifest.id);
    const rightIndex = index.get(right.manifest.id);
    if (leftIndex === undefined && rightIndex === undefined) {
      return comparePluginOrder(left.manifest, right.manifest);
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
 * 对市场条目执行稳定排序
 * @param items 市场条目
 * @returns 排序后的市场条目
 */
export const sortMarketplaceItems = <
  T extends { id: string; name: string },
>(
  items: readonly T[],
): T[] => [...items].sort((left, right) => comparePluginOrder(left, right));

/**
 * 解析不可用插件列表
 * @param installed 已注册插件
 * @param diagnostics 诊断条目
 * @returns 不可用插件列表
 */
export const resolveUnavailablePlugins = (
  installed: readonly DownloadPluginDescriptor[],
  diagnostics: readonly DownloadPluginDiagnosticsItem[] | undefined,
): UnavailablePluginEntry[] => {
  const installedIds = new Set(
    installed.map((plugin) => plugin.manifest.id),
  );
  return [...(diagnostics ?? [])]
    .filter(
      (item) => Boolean(item.loadError) || !installedIds.has(item.id),
    )
    .map((item) => ({
      id: item.id,
      name: item.name,
      builtin: item.builtin,
      error: item.loadError ?? '',
    }))
    .sort((left, right) => comparePluginOrder(left, right));
};
