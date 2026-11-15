import type {
  BeforeCreatePluginEffects,
  BeforeFinalizePluginEffects,
} from '../types';

/** 判断是否为普通对象 */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * 归一化创建前钩子结果
 * @param value 沙箱返回值
 * @returns 钩子效果
 */
export const normalizeBeforeCreateResult = (
  value: unknown,
): BeforeCreatePluginEffects | undefined => {
  if (value === null || value === undefined) {
    return undefined;
  }
  if (!isRecord(value)) {
    throw new Error('插件 beforeCreate 必须返回对象');
  }
  return value as BeforeCreatePluginEffects;
};

/**
 * 归一化完成前钩子结果
 * @param value 沙箱返回值
 * @returns 钩子效果
 */
export const normalizeBeforeFinalizeResult = (
  value: unknown,
): BeforeFinalizePluginEffects | undefined => {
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
  return { filePath: value.filePath };
};
