/**
 * thoughtSignatureCompatCore — Gemini 思考签名回放兼容轴纯核心
 *
 * 口径：
 * - 能力位 base64SkipThoughtSignature 缺省 false，表示保持历史回放语义；
 * - 开启后请求侧剥离历史中的 thoughtSignature，响应侧不再外发签名；
 * - 仅 Gemini 协议链路读取该能力位，非 Gemini 链路不产生任何改写。
 */

/** 思考签名回放形态（replay 原样回放｜strip 剥离签名） */
export type ThoughtSignatureReplayMode = 'replay' | 'strip';

/** 思考签名回放能力位（与 ModelCapabilities 结构兼容） */
export interface ThoughtSignatureReplayCapabilities {
  /** info 上游不接受回放的 base64 思考签名（开启后剥离） */
  base64SkipThoughtSignature?: boolean;
}

/**
 * 解析思考签名回放形态
 *
 * @param capabilities 能力位（缺省或 false 时原样回放）
 * @returns replay 原样回放｜strip 剥离签名
 */
export function resolveThoughtSignatureReplayMode(
  capabilities?: ThoughtSignatureReplayCapabilities,
): ThoughtSignatureReplayMode {
  return capabilities?.base64SkipThoughtSignature === true ? 'strip' : 'replay';
}

/**
 * 是否剥离思考签名
 *
 * @param capabilities 能力位
 * @returns true 表示剥离
 */
export function shouldStripThoughtSignature(
  capabilities?: ThoughtSignatureReplayCapabilities,
): boolean {
  return resolveThoughtSignatureReplayMode(capabilities) === 'strip';
}

/**
 * 剥离单个 part 的 thoughtSignature（不可变）
 *
 * @param part 携带可选 thoughtSignature 的 Gemini part
 * @returns 无签名字段的新对象；未携带签名时原样返回
 */
export function stripThoughtSignatureFromPart<T extends { thoughtSignature?: string }>(
  part: T,
): T {
  if (part.thoughtSignature === undefined) return part;
  const next = { ...part };
  delete next.thoughtSignature;
  return next;
}

/**
 * 剥离 providerMetadata.google.thoughtSignature（不可变）
 *
 * @param metadata AI SDK provider metadata
 * @returns 移除签名后的 metadata；无签名或结构不符时原样返回
 */
export function stripThoughtSignatureFromMetadata(
  metadata: Record<string, unknown> | undefined,
): Record<string, unknown> | undefined {
  if (!metadata) return metadata;
  const google = metadata.google;
  if (!google || typeof google !== 'object') return metadata;
  const googleRecord = { ...(google as Record<string, unknown>) };
  if (googleRecord.thoughtSignature === undefined) return metadata;
  delete googleRecord.thoughtSignature;
  const next = { ...metadata };
  if (Object.keys(googleRecord).length === 0) {
    delete next.google;
  } else {
    next.google = googleRecord;
  }
  // info 只剩空壳时不再保留空的 metadata 容器
  return Object.keys(next).length === 0 ? undefined : next;
}
