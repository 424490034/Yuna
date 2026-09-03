/** Async 迁移 — DEV 环境调试日志（生产构建静默，替代无守卫的 console.log 埋点） */

/** 是否为开发环境 */
const isDev = import.meta.env.DEV;

/**
 * DEV 环境调试日志（生产构建不输出）
 * @param args 日志参数
 */
export function debugLog(...args: unknown[]): void {
  if (isDev) {
    // eslint-disable-next-line no-console
    console.log(...args);
  }
}
