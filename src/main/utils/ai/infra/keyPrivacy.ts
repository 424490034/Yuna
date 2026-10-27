/**
 * key 隐私工具（池相关日志脱敏）
 *
 * 口径：
 * - 轮转池/白名单相关日志禁止输出完整 key；
 * - 统一脱敏为尾 4 位（短 key 全掩码）。
 */

/**
 * key 日志脱敏：仅保留尾 4 位
 *
 * @param key 原始 key
 * @returns 形如 `****abcd` 的脱敏串（短 key 全掩码，空串原样）
 */
export function maskKeyTail(key: string): string {
  if (!key) {
    return '';
  }
  if (key.length <= 4) {
    return '****';
  }
  return `****${key.slice(-4)}`;
}
