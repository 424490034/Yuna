/**
 * testChannelEndpoints：本地模拟渠道的测试端点解析。
 * 仅接受本机 http 地址，生产默认不设置环境变量时完全走官方端点。
 */

/** 本机回环主机白名单 */
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

/**
 * 读取测试端点环境变量，仅允许本机 http 地址。
 * @param envName 环境变量名
 * @returns 规范化后的本机地址；未设置或非法时返回 null
 */
export function resolveLocalFakeEndpoint(envName: string): string | null {
  const raw = process.env[envName]?.trim() ?? '';
  if (raw === '') {
    return null;
  }
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' || !LOOPBACK_HOSTS.has(parsed.hostname)) {
      return null;
    }
    return raw.replace(/\/+$/, '');
  } catch {
    return null;
  }
}
