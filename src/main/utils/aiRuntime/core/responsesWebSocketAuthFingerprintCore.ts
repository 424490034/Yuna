/**
 * responsesWebSocketAuthFingerprintCore — WebSocket 鉴权指纹
 *
 * 连接池按「provider + 账号 Key + 影响鉴权的请求头变体」隔离物理连接：
 * 指纹使用不可逆 hash，避免不同账户/凭据变体串用同一条已鉴权连接，
 * 同时不让原始 Key 进入键字符串（日志/诊断可安全输出）。
 */

import { createHash } from 'node:crypto';

/** 影响鉴权的请求头（变体参与指纹） */
const AUTH_FINGERPRINT_HEADER_NAMES = new Set([
  'authorization',
  'proxy-authorization',
  'x-api-key',
  'api-key',
  'x-goog-api-key',
  'x-auth-token',
  'api-token',
  'openai-organization',
  'openai-project',
  'anthropic-version',
  'anthropic-beta',
  'cookie',
]);

/**
 * 计算鉴权指纹：provider + 账号 Key + 鉴权头变体做 sha256 截断。
 *
 * @param input provider、账号 Key 与最终请求头
 * @returns 32 位十六进制不可逆指纹
 */
export function responsesWebSocketAuthFingerprint(input: {
  provider: string;
  accountKey: string;
  headers: Record<string, string>;
}): string {
  const variants = Object.entries(input.headers)
    .filter(([name]) => AUTH_FINGERPRINT_HEADER_NAMES.has(name.toLowerCase()))
    .map(([name, value]) => `${name.toLowerCase()}=${value}`)
    .sort()
    .join('\n');
  return createHash('sha256')
    .update(`${input.provider}\u0000${input.accountKey}\u0000${variants}`)
    .digest('hex')
    .slice(0, 32);
}
