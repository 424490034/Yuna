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
    return { version: 1, plugins };
  };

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
      return [...entries.values()].map(toDescriptor);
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
      return [...entries.values()]
        .filter(
          (entry) =>
            entry.enabled && entry.definition.manifest.hooks.includes(hook),
        )
        .sort((left, right) =>
          left.definition.manifest.id.localeCompare(
            right.definition.manifest.id,
          ),
        )
        .map((entry) => entry.definition);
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
