import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { getUserDataPath } from '../aria2/utils';
import { aria2Logger } from '../logger';
import { normalizeHookRanks, normalizePluginIdList } from './order';
import type {
  DownloadPluginConfig,
  DownloadPluginLogEntry,
  DownloadPluginPersistedPlugin,
  DownloadPluginPersistedState,
  DownloadPluginStore,
} from './types';

/** 存储文件名 */
const STORE_FILE_NAME = 'plugins.json';

/** 空状态 */
const createEmptyState = (): DownloadPluginPersistedState => ({
  version: 1,
  plugins: {},
});

/**
 * 判断是否为普通对象
 * @param value 待判断值
 * @returns 是否为普通对象
 */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * 归一化配置集合
 * @param value 原始配置
 * @returns 合法配置集合
 */
const normalizeConfig = (value: unknown): DownloadPluginConfig => {
  if (!isRecord(value)) {
    return {};
  }
  const config: DownloadPluginConfig = {};
  Object.entries(value).forEach(([key, item]) => {
    if (
      typeof item === 'string' ||
      typeof item === 'number' ||
      typeof item === 'boolean'
    ) {
      config[key] = item;
    }
  });
  return config;
};

/**
 * 归一化字符串映射
 * @param value 原始映射
 * @returns 合法字符串映射
 */
const normalizeStringMap = (value: unknown): Record<string, string> => {
  if (!isRecord(value)) {
    return {};
  }
  const result: Record<string, string> = {};
  Object.entries(value).forEach(([key, item]) => {
    if (typeof item === 'string') {
      result[key] = item;
    }
  });
  return result;
};

/**
 * 归一化日志条目
 * @param value 原始日志
 * @returns 合法日志列表
 */
const normalizeLogs = (value: unknown): DownloadPluginLogEntry[] => {
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .filter(
      (item): item is DownloadPluginLogEntry =>
        isRecord(item) &&
        typeof item.id === 'number' &&
        typeof item.time === 'number' &&
        (item.level === 'info' ||
          item.level === 'warn' ||
          item.level === 'error') &&
        typeof item.message === 'string',
    )
    .map((item) => ({
      id: item.id,
      time: item.time,
      level: item.level,
      message: item.message,
    }));
};

/**
 * 归一化单个插件状态
 * @param value 原始状态
 * @returns 插件状态
 */
const normalizePlugin = (value: unknown): DownloadPluginPersistedPlugin => {
  if (!isRecord(value)) {
    return {
      enabled: true,
      config: {},
      storage: {},
      logs: [],
    };
  }
  return {
    enabled: value.enabled !== false,
    config: normalizeConfig(value.config),
    storage: normalizeStringMap(value.storage),
    logs: normalizeLogs(value.logs),
  };
};

/**
 * 归一化持久化状态
 * @param value 原始状态
 * @returns 持久化状态
 */
const normalizeState = (value: unknown): DownloadPluginPersistedState => {
  if (!isRecord(value) || !isRecord(value.plugins)) {
    return createEmptyState();
  }
  const plugins: Record<string, DownloadPluginPersistedPlugin> = {};
  Object.entries(value.plugins).forEach(([id, plugin]) => {
    plugins[id] = normalizePlugin(plugin);
  });
  return {
    version: 1,
    plugins,
    order: normalizePluginIdList(value.order),
    hookRanks: normalizeHookRanks(value.hookRanks),
  };
};

/**
 * 创建文件存储
 * @param filePath 存储文件路径
 * @returns 插件状态存储
 */
export const createDownloadPluginStore = (
  filePath = resolve(getUserDataPath(), './download-plugins', STORE_FILE_NAME),
): DownloadPluginStore => ({
  load(): DownloadPluginPersistedState {
    try {
      const raw = readFileSync(filePath, 'utf8');
      return normalizeState(JSON.parse(raw) as unknown);
    } catch {
      return createEmptyState();
    }
  },

  save(state: DownloadPluginPersistedState): void {
    try {
      mkdirSync(dirname(filePath), { recursive: true });
      const temporaryPath = `${filePath}.tmp`;
      writeFileSync(temporaryPath, JSON.stringify(state), 'utf8');
      renameSync(temporaryPath, filePath);
    } catch (error) {
      aria2Logger.warn(
        '[Yuna-Aria2] persist download plugin state failed:',
        (error as Error).message,
      );
    }
  },
});
