/**
 * Token 用量口径归一
 *
 * AI SDK 的 inputTokens 为「含缓存读/写的总 prompt」；费用三桶与缓存未命中
 * 展示需要扣掉缓存部分，得到真实未缓存输入。少数直接回报未缓存输入的
 * provider 会出现 input 小于缓存量，此时按原值保留，避免误扣。
 */

/**
 * 计算真实未缓存输入 token
 * @param inputTokens 输入 token（AI SDK 口径含缓存）
 * @param cacheReadTokens 缓存读取 token
 * @param cacheWriteTokens 缓存写入 token
 * @returns 未缓存输入 token
 */
export function uncachedInputTokens(
  inputTokens: number | undefined,
  cacheReadTokens: number | undefined,
  cacheWriteTokens: number | undefined,
): number {
  const total = Math.max(0, inputTokens ?? 0);
  const cached = Math.max(0, cacheReadTokens ?? 0) + Math.max(0, cacheWriteTokens ?? 0);
  return total >= cached ? total - cached : total;
}
