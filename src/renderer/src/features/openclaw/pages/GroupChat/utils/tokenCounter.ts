/**
 * 统一Token计数工具
 * 使用gpt-tokenizer替代自实现的字符级估算
 * 基于BPE词表（o200k_base编码），精度与OpenAI API高度一致
 * 前后端共用，避免重复实现
 */
import { encode, decode } from 'gpt-tokenizer';

/**
 * 精确计算文本的Token数量
 * 使用gpt-tokenizer的o200k_base编码（GPT-4o/GPT-4.1默认编码）
 * @param text 待计算文本
 * @returns Token数量
 */
export function countTokens(text: string): number {
  if (!text) return 0;
  try {
    return encode(text).length;
  } catch {
    return fallbackEstimateTokens(text);
  }
}

/**
 * 检查文本是否在Token限制内
 * @param text 待检查文本
 * @param limit Token上限
 * @returns 是否在限制内
 */
export function isWithinTokenLimit(text: string, limit: number): boolean {
  if (!text) return true;
  try {
    return encode(text).length <= limit;
  } catch {
    return fallbackEstimateTokens(text) <= limit;
  }
}

/**
 * 截断文本到指定Token限制
 * @param text 原始文本
 * @param maxTokens 最大Token数
 * @returns 截断后的文本
 */
export function truncateToTokenLimit(text: string, maxTokens: number): string {
  if (!text) return text;
  try {
    const tokens = encode(text);
    if (tokens.length <= maxTokens) return text;
    return decode(tokens.slice(0, maxTokens));
  } catch {
    const estimatedChars = maxTokens * 2;
    return text.slice(0, estimatedChars);
  }
}

/* 兜底估算：当gpt-tokenizer加载失败时使用字符级近似 */
function fallbackEstimateTokens(text: string): number {
  if (!text) return 0;
  const chineseChars = (text.match(/[\u4e00-\u9fff]/g) ?? []).length;
  const cjkPunct = (text.match(/[\u3000-\u303f\uff00-\uffef]/g) ?? []).length;
  const otherChars = text.length - chineseChars - cjkPunct;
  return Math.ceil(chineseChars * 2 + cjkPunct * 1.5 + otherChars / 4);
}
