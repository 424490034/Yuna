/**
 * loopbackHost — 本机回环 Host 校验（防 DNS rebinding 共享防线）。
 *
 * nodeServer 仅限本机消费：nodeServer 全局 CORS 为 * 且 OPTIONS 直通，
 * 若请求 Host 被恶意 DNS 解析到本机（DNS rebinding），浏览器侧即视为同域、
 * 可携带跨站请求直达端点。所有插件管理/源码分发类端点入口必须校验 Host。
 */

/** 本机回环主机名白名单 */
const LOOPBACK_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * 校验请求 Host 是否为本机回环
 *
 * @param host 请求 Host 头（含端口）
 * @returns 回环主机名为 true
 */
export function isLoopbackHost(host: unknown): boolean {
  if (typeof host !== 'string' || host.length === 0) {
    return false;
  }
  const hostname = host.startsWith('[')
    ? host.slice(0, host.indexOf(']') + 1)
    : (host.split(':')[0] ?? '');
  return LOOPBACK_HOSTNAMES.has(hostname.toLowerCase());
}
