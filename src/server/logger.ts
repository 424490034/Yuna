/**
 * Headless Server 轻量日志
 * 仅输出时间、级别与文本，避免携带密钥或请求体
 */

/** 测试环境不输出日志，避免干扰用例结果 */
const SILENT = process.env.NODE_ENV === 'test';

/**
 * 格式化日志前缀
 * @param level 日志级别
 * @returns 前缀
 */
const prefix = (level: string): string => {
  return `[yuna-server] ${new Date().toISOString()} ${level}`;
};

/**
 * 输出普通日志
 * @param message 日志内容
 */
export const logInfo = (message: string): void => {
  if (!SILENT) {
    console.log(`${prefix('INFO')} ${message}`);
  }
};

/**
 * 输出警告日志
 * @param message 日志内容
 */
export const logWarn = (message: string): void => {
  if (!SILENT) {
    console.warn(`${prefix('WARN')} ${message}`);
  }
};

/**
 * 输出错误日志
 * @param message 日志内容
 */
export const logError = (message: string): void => {
  if (!SILENT) {
    console.error(`${prefix('ERROR')} ${message}`);
  }
};
