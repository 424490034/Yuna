/** 单个插件日志上限 */
export const MAX_LOGS = 200;

/** 单条日志长度上限 */
export const MAX_LOG_LENGTH = 4000;

/** 日志持久化延迟 */
export const PERSIST_DELAY_MS = 300;

/**
 * 归一化插件标识
 * @param pluginId 插件标识
 * @returns 去空白后的标识
 */
export const normalizePluginId = (pluginId: string): string =>
  pluginId.trim();

/**
 * 截断日志内容
 * @param message 原始日志
 * @returns 截断后的日志
 */
export const truncateLog = (message: string): string =>
  message.length > MAX_LOG_LENGTH
    ? `${message.slice(0, MAX_LOG_LENGTH)}…`
    : message;
