/**
 * 侧边对话上下文压缩判定：短上下文直接使用原文，长上下文才交给模型压缩。
 */

/** 原始上下文直通上限（字符）：不超过该值时不发起模型摘要 */
export const SIDE_CONTEXT_RAW_PASSTHROUGH_MAX_CHARS = 1200;

/** 压缩上下文输出上限（字符） */
export const SIDE_CONTEXT_COMPRESSED_MAX_CHARS = 200;

/**
 * 判断侧边对话上下文是否需要后台模型压缩。
 * @param rawDigest 父会话最近进展原文
 * @returns true=需要压缩
 */
export function shouldCompressSideContextDigest(rawDigest: string): boolean {
  return rawDigest.trim().length > SIDE_CONTEXT_RAW_PASSTHROUGH_MAX_CHARS;
}

/**
 * 归一压缩输出（去首尾空白并限制长度）。
 * @param text 模型返回正文
 * @returns 可写入上下文的摘要
 */
export function clampSideContextDigest(text: string): string {
  return text.trim().slice(0, SIDE_CONTEXT_COMPRESSED_MAX_CHARS);
}
