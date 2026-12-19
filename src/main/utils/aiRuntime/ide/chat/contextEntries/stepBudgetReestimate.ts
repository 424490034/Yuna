/**
 * step 预算增量重算（派生视图变化后的区段级重估）
 *
 * 口径：
 * - 基线是 prepareStep 对发送前消息数组的整段估算（`estimateHistoryTokens`）；
 * - 轮内压缩 / 裁剪改变派生视图后，只对**被替换区段**重估差值并校正基线，
 *   不做全量历史重估（性能红线：失效粒度到区段）；
 * - 估算统一走 `estimateHistoryTokens` 门面（与基线同口径；文本段复用
 *   tokenizerEstimateCache 指纹缓存，占位文本跨 step 命中缓存）。
 */
import type { ModelMessage } from 'ai';
import { estimateHistoryTokens, type TokenEstimateContext } from '../chatContextCore';

/** 估算投影项（与 step 基线估算同口径的 role + 文本） */
export interface StepEstimateItem {
  /** 角色 */
  role: string;
  /** 文本正文（结构化正文序列化后的稳定文本，图片二进制载荷已剥离） */
  content: string;
  /** 图片引用计数占位（按目标 provider 单图 token 档计入，不再按 base64 字符计费） */
  parts?: Array<{ kind: 'image_ref' }>;
}

/** 区段替换重估入参 */
export interface SegmentReplaceReestimateInput {
  /** 派生变更前的估算基线（token） */
  baselineTokens: number;
  /** 被替换区段（投影项，估算后从基线扣减） */
  removed: readonly StepEstimateItem[];
  /** 替换后区段（投影项，估算后加回） */
  replacements: readonly StepEstimateItem[];
  /** 计量上下文（与基线估算同口径；缺省走字符级启发式） */
  context?: TokenEstimateContext;
}

/** 裁剪视图重估入参 */
export interface TrimmedViewReestimateInput {
  /** 裁剪前消息数组（与基线估算同口径输入） */
  before: readonly ModelMessage[];
  /** 裁剪后消息数组（copy-on-write：未变消息共享引用） */
  after: readonly ModelMessage[];
  /** 裁剪前的估算基线（token） */
  baselineTokens: number;
  /** 计量上下文（与基线估算同口径） */
  context?: TokenEstimateContext;
}

/** 判定结构化内容块是否携带图片二进制载荷 */
function isImageMediaType(mediaType: unknown): boolean {
  return typeof mediaType === 'string' && mediaType.startsWith('image/');
}

/**
 * 结构化内容估算净化：剥离图片/文件二进制 base64 载荷并按图片引用计数
 *
 * 图片载荷若按字符计入估算会虚增数十万 token，令每个 step 都误判超限并反复触发
 * 轮内压缩/裁剪；这里保留文本语义与结构骨架，图片统一折算为图片引用由估算层按
 * provider 单图 token 档计价。
 *
 * @param value 待净化值
 * @param imageRefs 图片引用计数收集器
 * @returns 净化后的值
 */
function sanitizeEstimateContent(value: unknown, imageRefs: Array<{ kind: 'image_ref' }>): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeEstimateContent(item, imageRefs));
  }
  if (!value || typeof value !== 'object') {
    return value;
  }
  const record = value as Record<string, unknown>;
  const type = typeof record.type === 'string' ? record.type : '';
  /** 跳过二进制载荷键并递归净化其余字段 */
  const sanitizeFields = (skipKeys: ReadonlySet<string>): Record<string, unknown> => {
    const sanitized: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(record)) {
      if (skipKeys.has(key)) {
        continue;
      }
      sanitized[key] = sanitizeEstimateContent(item, imageRefs);
    }
    return sanitized;
  };
  // info 媒体/文件块：图片块计数后剥离数据载荷，非图片文件仅保留元信息
  if (type === 'media' || type === 'file-data' || type === 'image-data') {
    if (isImageMediaType(record.mediaType)) {
      imageRefs.push({ kind: 'image_ref' });
    }
    return sanitizeFields(new Set(['data']));
  }
  // info 多模态分片：图片/图片文件块剥离内联 image 载荷
  if (type === 'image' || type === 'file') {
    if (type === 'image' || isImageMediaType(record.mediaType)) {
      imageRefs.push({ kind: 'image_ref' });
    }
    return sanitizeFields(new Set(['image', 'data']));
  }
  return sanitizeFields(new Set());
}

/**
 * 消息 → 估算投影（与 prepareStep 基线估算同口径）
 *
 * 字符串正文直取；结构化正文 JSON 序列化为稳定文本，内联图片 base64 剥离为图片
 * 引用计数（无图片时逐字节保持既有序列化口径）。
 *
 * @param message 消息
 * @returns 估算投影项
 */
export function projectStepEstimateItem(message: ModelMessage): StepEstimateItem {
  if (typeof message.content === 'string') {
    return { role: message.role, content: message.content };
  }
  const structured = message.content ?? [];
  const imageRefs: Array<{ kind: 'image_ref' }> = [];
  const sanitized = sanitizeEstimateContent(structured, imageRefs);
  const changed = JSON.stringify(sanitized) !== JSON.stringify(structured);
  return {
    role: message.role,
    content: JSON.stringify(changed ? sanitized : structured),
    ...(imageRefs.length > 0 ? { parts: imageRefs } : {}),
  };
}

/**
 * 区段替换后的增量重估
 *
 * 结果 = 基线 − 被弃区段估算 + 替换区段估算（下限 0）。
 * 仅估算两个小区段，不做全量历史重估。
 *
 * @param input 重估入参
 * @returns 重估后的 token 数
 */
export function reestimateAfterSegmentReplace(input: SegmentReplaceReestimateInput): number {
  const removedTokens = estimateHistoryTokens([...input.removed], input.context);
  const replacementTokens = estimateHistoryTokens([...input.replacements], input.context);
  return Math.max(0, input.baselineTokens - removedTokens + replacementTokens);
}

/**
 * 裁剪后的增量重估（copy-on-write 身份对比）
 *
 * 裁剪器按 copy-on-write 产出消息数组：未裁剪消息与输入共享引用，
 * 逐下标身份对比即可定位被替换区段，仅对这些下标做前后估算差值。
 *
 * @param input 重估入参
 * @returns 重估后的 token 数（下限 0）
 */
export function reestimateAfterTrimmedView(input: TrimmedViewReestimateInput): number {
  let delta = 0;
  const length = Math.min(input.before.length, input.after.length);
  for (let index = 0; index < length; index += 1) {
    const previous = input.before[index];
    const current = input.after[index];
    // info 未变消息共享引用：跳过（不重估，保证增量粒度只落在被替换区段）
    if (previous === current) {
      continue;
    }
    delta +=
      estimateHistoryTokens([projectStepEstimateItem(current)], input.context) -
      estimateHistoryTokens([projectStepEstimateItem(previous)], input.context);
  }
  return Math.max(0, input.baselineTokens + delta);
}
