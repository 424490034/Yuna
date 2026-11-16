import {
  assertValidManifest,
  mergeConfigDefaults,
} from '../../../main/utils/downloadPlugins/manifest';
import type {
  DownloadPluginConfig,
  DownloadPluginLogEntry,
  DownloadPluginLogLevel,
} from '../../../main/utils/downloadPlugins/types';
import { PluginError, toPluginError } from './errors';
import {
  MAX_LOGS,
  buildPluginState,
  cloneEntryMap,
  cloneRuntimeEntry,
  normalizePluginId,
  toPluginDescriptor,
  toRuntimeEntry,
} from './registryState';
import type {
  PluginDescriptor,
  PluginRegistry,
  PluginRuntimeEntry,
  PluginStore,
} from './types';

export { toPluginDescriptor } from './registryState';

/** 单条日志最大长度 */
const MAX_LOG_LENGTH = 2000;
/**
 * 创建插件注册表
 * @param options 注册表参数
 * @returns 插件注册表
 */
export const createHeadlessPluginRegistry = ({
  store,
  now = () => Date.now(),
}: {
  /** 状态存储 */
  store: PluginStore;
  /** 时间源 */
  now?: () => number;
}): PluginRegistry => {
  let entries = new Map<string, PluginRuntimeEntry>();
  let nextLogId = 1;

  /** 从持久化状态恢复 */
  const load = (): void => {
    const state = store.load();
    const next = new Map<string, PluginRuntimeEntry>();
    Object.values(state.plugins).forEach((stored) => {
      next.set(stored.manifest.id, toRuntimeEntry(stored));
    });
    entries = next;
    entries.forEach((entry) => {
      entry.logs.forEach((log) => {
        nextLogId = Math.max(nextLogId, log.id + 1);
      });
    });
  };

  load();

  /** 持久化并替换内存状态 */
  const commit = (next: Map<string, PluginRuntimeEntry>): void => {
    try {
      store.save(buildPluginState(next));
    } catch (error) {
      throw new PluginError(
        'PLUGIN_STORE_FAILED',
        500,
        `插件状态持久化失败：${toPluginError(error).message}`,
      );
    }
    entries = next;
  };

  /** 修改单个条目并持久化 */
  const mutateEntry = (
    pluginId: string,
    mutate: (entry: PluginRuntimeEntry) => void,
  ): PluginRuntimeEntry => {
    const next = cloneEntryMap(entries);
    const entry = next.get(normalizePluginId(pluginId));
    if (!entry) {
      throw new PluginError(
        'PLUGIN_NOT_FOUND',
        404,
        `插件不存在：${pluginId}`,
      );
    }
    mutate(entry);
    commit(next);
    return entry;
  };

  return {
    list(): PluginRuntimeEntry[] {
      return [...entries.values()]
        .sort((left, right) =>
          left.manifest.id.localeCompare(right.manifest.id),
        )
        .map(cloneRuntimeEntry);
    },
    has(pluginId: string): boolean {
      return entries.has(normalizePluginId(pluginId));
    },
    get(pluginId: string): PluginRuntimeEntry | undefined {
      const entry = entries.get(normalizePluginId(pluginId));
      return entry ? cloneRuntimeEntry(entry) : undefined;
    },
    register(entry: PluginRuntimeEntry): void {
      const id = normalizePluginId(entry.manifest.id);
      assertValidManifest(entry.manifest);
      if (entries.has(id)) {
        throw new PluginError(
          'PLUGIN_ALREADY_INSTALLED',
          409,
          `插件已存在：${id}`,
        );
      }
      const next = cloneEntryMap(entries);
      next.set(id, {
        ...cloneRuntimeEntry(entry),
        config: mergeConfigDefaults(entry.manifest, entry.config),
      });
      commit(next);
    },
    replace(entry: PluginRuntimeEntry): void {
      const id = normalizePluginId(entry.manifest.id);
      assertValidManifest(entry.manifest);
      const next = cloneEntryMap(entries);
      next.set(id, {
        ...cloneRuntimeEntry(entry),
        config: mergeConfigDefaults(entry.manifest, entry.config),
      });
      commit(next);
    },
    unregister(pluginId: string): void {
      const id = normalizePluginId(pluginId);
      if (!entries.has(id)) {
        throw new PluginError(
          'PLUGIN_NOT_FOUND',
          404,
          `插件不存在：${pluginId}`,
        );
      }
      const next = cloneEntryMap(entries);
      next.delete(id);
      commit(next);
    },
    setEnabled(pluginId: string, enabled: boolean): PluginDescriptor {
      return toPluginDescriptor(
        mutateEntry(pluginId, (target) => {
          target.enabled = enabled;
        }),
      );
    },
    getEnabled(hook) {
      return [...entries.values()]
        .filter(
          (entry) =>
            entry.enabled && entry.manifest.hooks.includes(hook),
        )
        .sort((left, right) =>
          left.manifest.id.localeCompare(right.manifest.id),
        )
        .map(cloneRuntimeEntry);
    },
    getConfig(pluginId: string): DownloadPluginConfig {
      const entry = entries.get(normalizePluginId(pluginId));
      return entry ? { ...entry.config } : {};
    },
    getStorage(pluginId: string): Record<string, string> {
      const entry = entries.get(normalizePluginId(pluginId));
      return entry ? { ...entry.storage } : {};
    },
    setStorageItem(pluginId: string, key: string, value: string): void {
      mutateEntry(pluginId, (entry) => {
        entry.storage[key] = value;
      });
    },
    deleteStorageItem(pluginId: string, key: string): void {
      mutateEntry(pluginId, (entry) => {
        delete entry.storage[key];
      });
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
      const log: DownloadPluginLogEntry = {
        id: nextLogId,
        time: now(),
        level,
        message: message.slice(0, MAX_LOG_LENGTH),
      };
      nextLogId += 1;
      const next = cloneEntryMap(entries);
      const target = next.get(entry.manifest.id);
      if (!target) {
        return;
      }
      target.logs.push(log);
      if (target.logs.length > MAX_LOGS) {
        target.logs.splice(0, target.logs.length - MAX_LOGS);
      }
      try {
        commit(next);
      } catch {
        entry.logs.push(log);
      }
    },
    getLogs(pluginId: string, limit = MAX_LOGS): DownloadPluginLogEntry[] {
      const entry = entries.get(normalizePluginId(pluginId));
      if (!entry) {
        return [];
      }
      const safeLimit = Math.max(1, Math.min(MAX_LOGS, Math.floor(limit)));
      return entry.logs.slice(-safeLimit).map((log) => ({ ...log }));
    },
    setLoadError(pluginId: string, error?: string): void {
      if (!entries.has(normalizePluginId(pluginId))) {
        return;
      }
      mutateEntry(pluginId, (entry) => {
        entry.record = {
          ...entry.record,
          lastError: error ? error.slice(0, 2000) : undefined,
        };
      });
    },
    flush(): void {
      store.save(buildPluginState(entries));
    },
    dispose(): void {
      try {
        store.save(buildPluginState(entries));
      } catch {
        // 释放阶段持久化失败不影响进程退出
      }
    },
  };
};
