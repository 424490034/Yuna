import type {
  PluginDescriptor,
  PluginRuntimeEntry,
  PluginState,
  StoredPluginEntry,
} from './types';

/** 每个插件最大日志条数 */
export const MAX_LOGS = 200;

/** 规范化插件标识 */
export const normalizePluginId = (pluginId: string): string =>
  pluginId.trim();

/**
 * 复制运行时条目
 * @param entry 原始条目
 * @returns 条目副本
 */
export const cloneRuntimeEntry = (
  entry: PluginRuntimeEntry,
): PluginRuntimeEntry => ({
  ...entry,
  config: { ...entry.config },
  storage: { ...entry.storage },
  logs: [...entry.logs],
});

/**
 * 转换存储条目为运行时条目
 * @param entry 存储条目
 * @returns 运行时条目
 */
export const toRuntimeEntry = (
  entry: StoredPluginEntry,
): PluginRuntimeEntry => cloneRuntimeEntry(entry);

/**
 * 构造插件摘要
 * @param entry 运行时条目
 * @returns 插件摘要
 */
export const toPluginDescriptor = (
  entry: PluginRuntimeEntry,
): PluginDescriptor => ({
  manifest: entry.manifest,
  enabled: entry.enabled,
  config: { ...entry.config },
  logs: entry.logs.slice(-50),
  record: entry.record,
});

/**
 * 构造持久化状态
 * @param source 运行时条目集合
 * @returns 持久化状态
 */
export const buildPluginState = (
  source: Map<string, PluginRuntimeEntry>,
): PluginState => {
  const plugins: Record<string, StoredPluginEntry> = {};
  source.forEach((entry, id) => {
    plugins[id] = {
      manifest: entry.manifest,
      record: entry.record,
      enabled: entry.enabled,
      config: { ...entry.config },
      storage: { ...entry.storage },
      logs: entry.logs.slice(-MAX_LOGS),
    };
  });
  return { version: 1, plugins };
};

/**
 * 克隆条目集合
 * @param entries 当前条目
 * @returns 条目集合副本
 */
export const cloneEntryMap = (
  entries: Map<string, PluginRuntimeEntry>,
): Map<string, PluginRuntimeEntry> =>
  new Map(
    [...entries.entries()].map(([id, entry]) => [
      id,
      cloneRuntimeEntry(entry),
    ]),
  );
