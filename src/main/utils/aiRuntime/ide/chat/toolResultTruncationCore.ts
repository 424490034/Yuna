/**
 * toolResultTruncationCore — 工具结果单遍截断纯核心（洋葱圈 Core 层）
 * 职责：从原始结果一次扫描内求行数并物化最终保留片段，
 * 避免「先按中间阈值截断、再对同一原文重复扫描统计」的多遍开销。
 * 输出内存上界 = 保留片段预算 + 标注，不复制整段原文。
 */

import {
  buildMiddleTruncateMeta,
  buildTruncateMeta,
  countLines,
  type ToolOutputTruncateMeta,
} from './toolOutputMetaCore';

/** 头部截断结果（body 已按最终帽裁剪） */
export interface HeadTruncationResult {
  body: string;
  meta: ToolOutputTruncateMeta;
}

/** 中段省略的保留片段（供调用方拼装标记与提示） */
export interface MiddlePreviewParts {
  head: string;
  tail: string;
  meta: ToolOutputTruncateMeta;
}

/**
 * 头部单遍截断：仅保留前 maxChars 个字符，并一次扫描求得原文行数。
 * @param text 原始工具结果
 * @param maxChars 最终保留字符上限
 * @returns 未超上限返回 null（零改写）；超限返回裁剪结果与元数据
 */
export function truncateHeadSinglePass(
  text: string,
  maxChars: number,
): HeadTruncationResult | null {
  if (maxChars <= 0 || text.length <= maxChars) {
    return null;
  }
  // info 唯一一次完整原文扫描：统计总行数后复用，不再二次扫描原文
  const originalLines = countLines(text);
  const body = text.slice(0, maxChars);
  const meta = buildTruncateMeta({
    original: text,
    kept: body,
    direction: 'head',
    originalLines,
  });
  return { body, meta };
}

/**
 * 中段省略单遍截取：一次扫描求原文行数，只物化头部与尾部保留片段。
 * @param args text 原文 / headChars 头部字符预算 / tailChars 尾部字符预算
 * @returns 未超总预算返回 null（零改写）；超限返回头尾片段与元数据
 */
export function sliceMiddlePreviewSinglePass(args: {
  text: string;
  headChars: number;
  tailChars: number;
}): MiddlePreviewParts | null {
  const { text, headChars, tailChars } = args;
  if (headChars < 0 || tailChars < 0) {
    return null;
  }
  const keepChars = headChars + tailChars;
  if (keepChars <= 0 || text.length <= keepChars) {
    return null;
  }
  // info 唯一一次完整原文扫描：统计总行数后复用，头尾片段只在有界切片内统计
  const originalLines = countLines(text);
  const head = text.slice(0, headChars);
  const tail = tailChars > 0 ? text.slice(text.length - tailChars) : '';
  const meta = buildMiddleTruncateMeta({
    original: text,
    head,
    tail,
    originalLines,
  });
  return { head, tail, meta };
}
