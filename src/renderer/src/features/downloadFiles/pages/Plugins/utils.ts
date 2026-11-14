import type { DownloadPluginConfigField } from '../../../../../../main/utils/downloadPlugins/types';

/**
 * 格式化日志时间
 * @param time 时间戳
 * @returns 时间文本
 */
export const formatLogTime = (time: number): string => {
  const date = new Date(time);
  return `${date.toLocaleDateString()} ${date.toLocaleTimeString()}`;
};

/**
 * 读取字段初始值
 * @param field 配置字段
 * @param config 当前配置
 * @returns 字段值
 */
export const resolveFieldValue = (
  field: DownloadPluginConfigField,
  config: Record<string, string | number | boolean>,
): string | number | boolean => {
  const value = config[field.key];
  return value === undefined ? field.defaultValue : value;
};
