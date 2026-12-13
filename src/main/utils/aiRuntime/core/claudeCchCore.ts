/**
 * claudeCchCore — Claude Code 计费证明 cch 的计算与就地改写（纯核心，无 IO）
 *
 * billing 头内的 cch 占位 `00000` 按「含占位的完整未压缩请求体」计算：
 * 取 XXH64(body, seed) 低 20 位转 5 位十六进制，再就地替换占位数字。
 */

import { CLAUDE_BILLING_HEADER_PREFIX } from './claudeCodeFingerprintCore';
import { xxHash64 } from './xxhash64Core';

/** cch 计算种子（无符号 64 位） */
export const CLAUDE_CCH_SEED = 0x4d659218e32a3268n;

/** cch 占位串 */
export const CLAUDE_CCH_PLACEHOLDER = 'cch=00000';

/** 占位与 billing 锚点之间允许的最大字节跨度 */
const CCH_SEARCH_WINDOW = 150;

/** billing 系统块的 JSON 精确前缀（用于定位 cch 所在块） */
const BILLING_SYSTEM_MARKER = `"system":[{"type":"text","text":"${CLAUDE_BILLING_HEADER_PREFIX}`;

/** cch 改写状态 */
export type ClaudeCchPatchStatus = 'patched' | 'no-billing-header' | 'unanchored';

/** cch 改写结果 */
export interface ClaudeCchPatchResult {
  /** 改写状态 */
  status: ClaudeCchPatchStatus;
  /** 改写后的请求体（未改写时原样返回） */
  body: string;
}

/** 计算含占位请求体的 cch（低 20 位、5 位十六进制） */
export function computeClaudeCch(body: string): string {
  const hash = xxHash64(body, CLAUDE_CCH_SEED);
  return (hash & 0xfffffn).toString(16).padStart(5, '0');
}

/**
 * 在含 Claude Code billing 头的请求体上就地改写 cch。
 *
 * @param body 未压缩请求体
 * @returns 改写状态与请求体
 */
export function patchClaudeCch(body: string): ClaudeCchPatchResult {
  if (!body.includes(CLAUDE_CCH_PLACEHOLDER)) {
    return { status: 'no-billing-header', body };
  }
  const markerIndex = body.indexOf(BILLING_SYSTEM_MARKER);
  // info 无 billing 系统块锚点：视为非 billing 请求，原样透传
  if (markerIndex === -1) {
    return { status: 'no-billing-header', body };
  }
  const searchFrom = markerIndex + BILLING_SYSTEM_MARKER.length;
  const placeholderIndex = body.indexOf(CLAUDE_CCH_PLACEHOLDER, searchFrom);
  // info 占位缺失或超出窗口：无法定位，保持未篡改
  if (placeholderIndex === -1 || placeholderIndex - searchFrom > CCH_SEARCH_WINDOW) {
    return { status: 'unanchored', body };
  }
  // info 以占位在场的完整请求体计算，再就地替换 5 位数字，保持其余字节不变
  const cch = computeClaudeCch(body);
  const digitsStart = placeholderIndex + 'cch='.length;
  const patched = body.slice(0, digitsStart) + cch + body.slice(digitsStart + 5);
  return { status: 'patched', body: patched };
}
