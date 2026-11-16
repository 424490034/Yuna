import type { DownloadPluginApi } from '../../../main/utils/downloadPlugins/types';
import type { PluginRuntimeEntry } from './types';

/** 判断是否为普通对象 */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * 归一化完成前钩子结果
 * @param value 原始结果
 * @returns 文件路径或 undefined
 */
export const normalizeBeforeFinalize = (
  value: unknown,
): string | undefined => {
  if (value === null || value === undefined) {
    return undefined;
  }
  if (!isRecord(value)) {
    throw new Error('插件 beforeFinalize 必须返回对象');
  }
  Object.keys(value).forEach((key) => {
    if (key !== 'filePath') {
      throw new Error(`插件 beforeFinalize 返回了不允许的字段：${key}`);
    }
  });
  if (value.filePath === undefined) {
    return undefined;
  }
  if (
    typeof value.filePath !== 'string' ||
    !value.filePath.trim() ||
    value.filePath.length > 32 * 1024 ||
    value.filePath.includes('\0')
  ) {
    throw new Error('插件 beforeFinalize 返回的文件路径不合法');
  }
  return value.filePath;
};

/**
 * 构造声明式钩子接口
 * @param entry 插件条目
 * @returns 插件接口
 */
export const buildDeclarativeApi = (
  entry: PluginRuntimeEntry,
): DownloadPluginApi => ({
  pluginId: entry.manifest.id,
  config: { ...entry.config },
  capabilities: {
    log: {
      info: () => undefined,
      warn: () => undefined,
      error: () => undefined,
    },
  },
});
