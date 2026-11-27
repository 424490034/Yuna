/**
 * async-job-delivery — 后台任务结果投递正文的安全裁剪。
 *
 * 结果超过内联上限时只投递「头部预览 + 尾部收口」并附 artifact 指针，
 * 避免单条后台结果把投递轮上下文整体撑爆；完整原文仍可经指针回读。
 */

import { spillUrl, spillUrlIds } from './localSpillCore';

/** 结果内联上限（字符）：不超过该值原样投递 */
export const ASYNC_INLINE_RESULT_MAX_CHARS = 12_000;

/** 截断预览上限（字符）：头部保留量 */
export const ASYNC_PREVIEW_MAX_CHARS = 4_000;

/** 截断预览尾部保留量（字符）：工具在流后追加的告警/退出码/耗时 */
export const ASYNC_PREVIEW_TAIL_CHARS = 1_000;

/** 截断标记 */
const TRUNCATION_MARKER = '[输出已截断，仅展示预览]';

/** 裁剪结论 */
export interface AsyncResultTruncation {
  /** 投递正文 */
  text: string;
  /** 是否发生截断 */
  truncated: boolean;
  /** artifact 指针（存在时） */
  artifactUrl?: string;
}

/** 从结果正文中提取已有的 local:// 溢出指针（取最后一个，通常是完整原文） */
function detectArtifactUrl(result: string): string | undefined {
  const ids = spillUrlIds(result);
  const last = ids[ids.length - 1];
  return last === undefined ? undefined : spillUrl(last);
}

/**
 * 裁剪后台结果正文：超内联上限时保留头 4k + 尾 1k，并附 artifact 指针。
 * @param result 结果正文
 * @param artifactUrl 调用方已知的完整原文指针（优先于正文内提取）
 * @returns 裁剪结论
 */
export function truncateAsyncResult(
  result: string,
  artifactUrl?: string,
): AsyncResultTruncation {
  if (result.length <= ASYNC_INLINE_RESULT_MAX_CHARS) {
    return { text: result, truncated: false, ...(artifactUrl ? { artifactUrl } : {}) };
  }
  const head = result.slice(0, ASYNC_PREVIEW_MAX_CHARS);
  const tail = result.slice(-ASYNC_PREVIEW_TAIL_CHARS);
  const preview = `${head}\n\n…${TRUNCATION_MARKER}…\n\n${tail}`;
  const pointer = artifactUrl ?? detectArtifactUrl(result);
  const text = pointer
    ? `${preview}\n\nFull output: ${pointer}`
    : `${preview}\n\n[完整输出未落盘，可在任务详情查看]`;
  return { text, truncated: true, ...(pointer ? { artifactUrl: pointer } : {}) };
}
