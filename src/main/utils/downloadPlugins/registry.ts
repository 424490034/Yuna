import {
  assertValidManifest,
  applyConfigPatch,
  mergeConfigDefaults,
} from './manifest';
import {
  MAX_LOGS,
  PERSIST_DELAY_MS,
  normalizePluginId,
  truncateLog,
} from './registryHelpers';
import {
  buildOrderSettings,
  isDownloadPluginHookName,
  normalizeHookRanks,
  normalizePluginIdList,
  resolvePluginIdOrder,
  sortByPluginOrder,
  toPluginOrderFields,
} from './order';
import type {
  DownloadPluginHookRanks,
  DownloadPluginOrderSettings,
} from './orderTypes';
import type { DownloadPluginRegistry } from './registryTypes';
import type {
  DownloadPluginConfig,
  DownloadPluginDefinition,
  DownloadPluginDescriptor,
  DownloadPluginHookName,
  DownloadPluginLogEntry,
  DownloadPluginLogLevel,
  DownloadPluginManifest,
  DownloadPluginPersistedState,
  DownloadPluginStore,
} from './types';

/** 插件运行时状态 */
interface PluginEntry {
  /** 插件定义 */
  definition: DownloadPluginDefinition;
  /** 是否启用 */
  enabled: boolean;
  /** 当前配置 */
  config: DownloadPluginConfig;
  /** 键值存储 */
  storage: Record<string, string>;
  /** 日志 */
  logs: DownloadPluginLogEntry[];
}

/**
 * 创建插件注册表
 * @param options 注册表参数
 * @returns 插件注册表
 */
export const createDownloadPluginRegistry = ({
  store,
  definitions,
  now = () => Date.now(),
}: {
  /** 持久化存储 */
  store: DownloadPluginStore;
  /** 内置插件定义 */
  definitions: DownloadPluginDefinition[];
  /** 时间源 */
  now?: () => number;
}): DownloadPluginRegistry => {
  const persisted = store.load();
  const entries = new Map<string, PluginEntry>();
  let explicitOrder = normalizePluginIdList(persisted.order);
  let hookRanks = normalizeHookRanks(persisted.hookRanks);
  let nextLogId = 1;
  let persistTimer: NodeJS.Timeout | null = null;

  /**
   * 创建插件运行时条目
   * @param definition 插件定义
   * @returns 运行时条目
   */
  const createEntry = (
    definition: DownloadPluginDefinition,
    source: DownloadPluginPersistedState = persisted,
  ): PluginEntry => {
    assertValidManifest(definition.manifest);
    const saved = source.plugins[definition.manifest.id];
    const logs = saved?.logs ? [...saved.logs] : [];
    logs.forEach((log) => {
      nextLogId = Math.max(nextLogId, log.id + 1);
    });
    return {
      definition,
      enabled: saved?.enabled ?? definition.manifest.enabled,
      config: mergeConfigDefaults(definition.manifest, saved?.config ?? {}),
      storage: { ...(saved?.storage ?? {}) },
      logs,
    };
  };

  definitions.forEach((definition) => {
    entries.set(definition.manifest.id, createEntry(definition));
  });

  /**
   * 构造持久化状态
   * @returns 持久化状态
   */
  const buildState = (): DownloadPluginPersistedState => {
    const plugins: DownloadPluginPersistedState['plugins'] = {};
    entries.forEach((entry, id) => {
      plugins[id] = {
        enabled: entry.enabled,
        config: { ...entry.config },
        storage: { ...entry.storage },
        logs: entry.logs.slice(-MAX_LOGS),
      };
    });
    const state: DownloadPluginPersistedState = { version: 1, plugins };
    if (explicitOrder.length > 0) {
      state.order = [...explicitOrder];
    }
    if (Object.keys(hookRanks).length > 0) {
      state.hookRanks = cloneHookRanks(hookRanks);
    }
    return state;
  };

  /**
   * 复制按钩子排序覆盖
   * @param ranks 排序覆盖
   * @returns 副本
   */
  const cloneHookRanks = (
    ranks: DownloadPluginHookRanks,
  ): DownloadPluginHookRanks => {
    const result: DownloadPluginHookRanks = {};
    Object.entries(ranks).forEach(([hook, ids]) => {
      result[hook as keyof DownloadPluginHookRanks] = [...ids];
    });
    return result;
  };

  /**
   * 读取全部插件排序字段
   * @returns 排序字段列表
   */
  const listOrderFields = () =>
    [...entries.values()].map((entry) =>
      toPluginOrderFields(entry.definition.manifest),
    );

  /**
   * 按顺序读取插件条目
   * @param preferred 优先顺序
   * @returns 排序后的条目
   */
  const orderedEntries = (
    preferred: readonly string[] = explicitOrder,
  ): PluginEntry[] => {
    const order = resolvePluginIdOrder(listOrderFields(), preferred);
    return sortByPluginOrder(
      [...entries.values()].map((entry) => ({
        id: entry.definition.manifest.id,
        entry,
      })),
      order,
    ).map((item) => item.entry);
  };

  /**
   * 读取排序设置
   * @returns 排序设置
   */
  const readOrderSettings = (): DownloadPluginOrderSettings =>
    buildOrderSettings(listOrderFields(), explicitOrder, hookRanks);

  /**
   * 立即写入持久化状态
   */
  const flush = (): void => {
    if (persistTimer) {
      clearTimeout(persistTimer);
      persistTimer = null;
    }
    store.save(buildState());
  };

  /**
   * 延迟写入持久化状态
   */
  const schedulePersist = (): void => {
    if (persistTimer) {
      return;
    }
    persistTimer = setTimeout(() => {
      persistTimer = null;
      store.save(buildState());
    }, PERSIST_DELAY_MS);
    persistTimer.unref?.();
  };

  /**
   * 读取插件条目
   * @param pluginId 插件标识
   * @returns 插件条目
   */
  const requireEntry = (pluginId: string): PluginEntry => {
    const entry = entries.get(normalizePluginId(pluginId));
    if (!entry) {
      throw new Error(`插件不存在：${pluginId}`);
    }
    return entry;
  };

  /**
   * 构造插件描述
   * @param entry 插件条目
   * @returns 插件描述
   */
  const toDescriptor = (entry: PluginEntry): DownloadPluginDescriptor => ({
    manifest: entry.definition.manifest,
    enabled: entry.enabled,
    config: { ...entry.config },
    configFields: entry.definition.manifest.config,
    logs: entry.logs.slice(-50),
  });

  return {
    list(): DownloadPluginDescriptor[] {
      return orderedEntries().map(toDescriptor);
    },

    register(definition: DownloadPluginDefinition): DownloadPluginDescriptor {
      const pluginId = normalizePluginId(definition.manifest.id);
      if (entries.has(pluginId)) {
        throw new Error(`插件已存在：${pluginId}`);
      }
      const entry = createEntry(definition, store.load());
      entries.set(pluginId, entry);
      flush();
      return toDescriptor(entry);
    },

    unregister(pluginId: string): void {
      const normalized = normalizePluginId(pluginId);
      if (!entries.delete(normalized)) {
        throw new Error(`插件不存在：${pluginId}`);
      }
      explicitOrder = explicitOrder.filter((id) => id !== normalized);
      Object.keys(hookRanks).forEach((hook) => {
        const key = hook as keyof DownloadPluginHookRanks;
        const remaining = (hookRanks[key] ?? []).filter(
          (id) => id !== normalized,
        );
        if (remaining.length > 0) {
          hookRanks[key] = remaining;
        } else {
          delete hookRanks[key];
        }
      });
      flush();
    },

    has(pluginId: string): boolean {
      return entries.has(normalizePluginId(pluginId));
    },

    get(pluginId: string): DownloadPluginDescriptor | undefined {
      const entry = entries.get(normalizePluginId(pluginId));
      return entry ? toDescriptor(entry) : undefined;
    },

    getManifest(pluginId: string): DownloadPluginManifest | undefined {
      return entries.get(normalizePluginId(pluginId))?.definition.manifest;
    },

    getEnabled(hook: DownloadPluginHookName): DownloadPluginDefinition[] {
      return orderedEntries([...(hookRanks[hook] ?? []), ...explicitOrder])
        .filter(
          (entry) =>
            entry.enabled && entry.definition.manifest.hooks.includes(hook),
        )
        .map((entry) => entry.definition);
    },

    getOrder(): DownloadPluginOrderSettings {
      return readOrderSettings();
    },

    setOrder(order: string[]): DownloadPluginOrderSettings {
      const normalized = normalizePluginIdList(order);
      explicitOrder =
        normalized.length > 0
          ? resolvePluginIdOrder(listOrderFields(), normalized)
          : [];
      flush();
      return readOrderSettings();
    },

    setHookRank(
      hook: DownloadPluginHookName,
      order: string[],
    ): DownloadPluginOrderSettings {
      if (!isDownloadPluginHookName(hook)) {
        throw new Error(`未知插件钩子：${String(hook)}`);
      }
      const eligible = new Set(
        [...entries.values()]
          .filter((entry) => entry.definition.manifest.hooks.includes(hook))
          .map((entry) => entry.definition.manifest.id),
      );
      const filtered = normalizePluginIdList(order).filter((id) =>
        eligible.has(id),
      );
      if (filtered.length > 0) {
        hookRanks[hook] = filtered;
      } else {
        delete hookRanks[hook];
      }
      flush();
      return readOrderSettings();
    },

    resetOrder(): DownloadPluginOrderSettings {
      explicitOrder = [];
      hookRanks = {};
      flush();
      return readOrderSettings();
    },

    pruneOrder(): void {
      const known = new Set(entries.keys());
      const nextOrder = explicitOrder.filter((id) => known.has(id));
      const nextRanks: DownloadPluginHookRanks = {};
      Object.entries(hookRanks).forEach(([hook, ids]) => {
        const filtered = ids.filter((id) => known.has(id));
        if (filtered.length > 0) {
          nextRanks[hook as keyof DownloadPluginHookRanks] = filtered;
        }
      });
      const orderChanged = nextOrder.length !== explicitOrder.length;
      const ranksChanged =
        JSON.stringify(nextRanks) !== JSON.stringify(hookRanks);
      explicitOrder = nextOrder;
      hookRanks = nextRanks;
      if (orderChanged || ranksChanged) {
        flush();
      }
    },

    getDefinition(pluginId: string): DownloadPluginDefinition | undefined {
      return entries.get(normalizePluginId(pluginId))?.definition;
    },

    setEnabled(
      pluginId: string,
      enabled: boolean,
    ): DownloadPluginDescriptor {
      const entry = requireEntry(pluginId);
      entry.enabled = enabled;
      flush();
      return toDescriptor(entry);
    },

    getConfig(pluginId: string): DownloadPluginConfig {
      return { ...requireEntry(pluginId).config };
    },

    updateConfig(
      pluginId: string,
      patch: Record<string, unknown>,
    ): DownloadPluginDescriptor {
      const entry = requireEntry(pluginId);
      entry.config = applyConfigPatch(
        entry.definition.manifest,
        entry.config,
        patch,
      );
      flush();
      return toDescriptor(entry);
    },

    getStorage(pluginId: string): Record<string, string> {
      return { ...requireEntry(pluginId).storage };
    },

    setStorageItem(pluginId: string, key: string, value: string): void {
      requireEntry(pluginId).storage[key] = value;
      flush();
    },

    deleteStorageItem(pluginId: string, key: string): void {
      delete requireEntry(pluginId).storage[key];
      flush();
    },

    appendLog(
      pluginId: string,
      level: DownloadPluginLogLevel,
      message: string,
    ): void {
      const entry = entries.get(normalizePluginId(pluginId));
      if (!entry) {
        return;
      }
      entry.logs.push({
        id: nextLogId,
        time: now(),
        level,
        message: truncateLog(message),
      });
      nextLogId += 1;
      if (entry.logs.length > MAX_LOGS) {
        entry.logs.splice(0, entry.logs.length - MAX_LOGS);
      }
      schedulePersist();
    },

    getLogs(pluginId: string, limit = MAX_LOGS): DownloadPluginLogEntry[] {
      const entry = entries.get(normalizePluginId(pluginId));
      if (!entry) {
        return [];
      }
      const safeLimit = Math.max(1, Math.min(MAX_LOGS, Math.floor(limit)));
      return entry.logs.slice(-safeLimit);
    },

    flush,

    dispose(): void {
      flush();
    },
  };
};

export type { DownloadPluginRegistry } from './registryTypes';
