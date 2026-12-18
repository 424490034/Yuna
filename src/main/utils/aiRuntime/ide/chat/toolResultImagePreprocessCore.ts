/**
 * toolResultImagePreprocessCore — 工具结果内联图片入账前预处理编排（洋葱圈 Core 层）
 *
 * 桌面控制等工具返回的原始截图常超过 provider 单图原始字节预算，落库外置后
 * 回放阶段会被预算守卫降级为文本占位，模型因此看不到界面。入账前按当前
 * provider 预算重编码超预算图片（透明走 WebP / 不透明走 JPEG），预算内的图片
 * 原样保留；预处理失败保持原图不丢内容。
 */

import {
  resolvePreprocessTargetBytes,
  type ImagePreprocessResult,
  type PreprocessImageBudgetOptions,
} from './imagePreprocessCore';
import type { ProviderImageBudgetIdentity } from '../../core/providerImageBudgetCore';
import type {
  AgentToolResultContent,
  AgentToolResultContentBlock,
  AgentToolResultImageBlock,
} from './structuredAssistantCore';

/** 单张图片预处理执行器（由 IO 层注入 worker 优先/主进程回退实现） */
export type ToolResultImagePreprocessor = (
  raw: Buffer,
  options: PreprocessImageBudgetOptions,
) => Promise<ImagePreprocessResult>;

/** 工具结果图片预处理统计（日志观测用） */
export interface ToolResultImagePreprocessStats {
  /** 扫描到的图片块总数 */
  total: number;
  /** 实际重编码的图片数 */
  processed: number;
  /** 在预算内保持原样的图片数 */
  skipped: number;
  /** 解码失败或重编码失败保持原样的图片数 */
  failed: number;
  /** 预处理前图片原始字节合计 */
  inputBytes: number;
  /** 预处理后图片原始字节合计 */
  outputBytes: number;
}

/** 工具结果图片预处理结果 */
export interface ToolResultImagePreprocessResult {
  /** 替换后的结构化内容（无变更时返回原引用） */
  content: AgentToolResultContent | undefined;
  /** 统计信息 */
  stats: ToolResultImagePreprocessStats;
}

/** data URL 前缀匹配（兼容带数据的 base64 图片） */
const DATA_URL_BASE64_RE = /^data:[^;]+;base64,/i;

/** 构造零值预处理统计 */
function createEmptyStats(): ToolResultImagePreprocessStats {
  return {
    total: 0,
    processed: 0,
    skipped: 0,
    failed: 0,
    inputBytes: 0,
    outputBytes: 0,
  };
}

/** 解码图片载荷为原始字节（非法/空载荷返回 null） */
function decodeImageBytes(data: unknown): Buffer | null {
  if (typeof data !== 'string') {
    return null;
  }
  const trimmed = data.trim();
  if (!trimmed) {
    return null;
  }
  const payload = DATA_URL_BASE64_RE.test(trimmed)
    ? trimmed.replace(DATA_URL_BASE64_RE, '')
    : trimmed;
  if (!payload) {
    return null;
  }
  try {
    const buffer = Buffer.from(payload, 'base64');
    return buffer.length > 0 ? buffer : null;
  } catch {
    return null;
  }
}

/** 构造重编码后的图片块（保留 source 其余字段与媒体类型别名字段） */
function rebuildImageBlock(
  block: AgentToolResultImageBlock,
  preprocessed: Extract<ImagePreprocessResult, { ok: true }>,
): AgentToolResultImageBlock {
  const source = block.source ?? {};
  const nextSource: Record<string, unknown> = {
    ...source,
    data: preprocessed.buffer.toString('base64'),
    media_type: preprocessed.mimeType,
  };
  if ('mediaType' in source) {
    nextSource.mediaType = preprocessed.mimeType;
  }
  if ('mimeType' in source) {
    nextSource.mimeType = preprocessed.mimeType;
  }
  return { ...block, source: nextSource };
}

/**
 * 工具结果内联图片入账前预处理。
 *
 * @param content 结构化工具结果内容（字符串/缺省时原样返回）
 * @param preprocessor 图片预处理执行器
 * @param options provider 预算身份（决定单图原始字节上限与预处理目标）
 * @returns 替换后的内容与统计（仅超预算图片触发重编码）
 */
export async function preprocessToolResultImages(
  content: AgentToolResultContent | undefined,
  preprocessor: ToolResultImagePreprocessor,
  options: { providerIdentity: ProviderImageBudgetIdentity },
): Promise<ToolResultImagePreprocessResult> {
  const stats = createEmptyStats();
  if (!Array.isArray(content)) {
    return { content, stats };
  }
  const targetBytes = resolvePreprocessTargetBytes(undefined, options.providerIdentity);
  let changed = false;
  const nextBlocks: AgentToolResultContentBlock[] = [];
  for (const block of content) {
    if (block.type !== 'image') {
      nextBlocks.push(block);
      continue;
    }
    stats.total += 1;
    const raw = decodeImageBytes(block.source?.data);
    if (!raw) {
      stats.failed += 1;
      nextBlocks.push(block);
      continue;
    }
    stats.inputBytes += raw.length;
    if (raw.length <= targetBytes) {
      stats.skipped += 1;
      stats.outputBytes += raw.length;
      nextBlocks.push(block);
      continue;
    }
    let result: ImagePreprocessResult;
    try {
      result = await preprocessor(raw, { providerIdentity: options.providerIdentity });
    } catch {
      stats.failed += 1;
      stats.outputBytes += raw.length;
      nextBlocks.push(block);
      continue;
    }
    if (!result.ok) {
      stats.failed += 1;
      stats.outputBytes += raw.length;
      nextBlocks.push(block);
      continue;
    }
    stats.processed += 1;
    stats.outputBytes += result.buffer.length;
    changed = true;
    nextBlocks.push(rebuildImageBlock(block, result));
  }
  return {
    content: changed ? nextBlocks : content,
    stats,
  };
}

/** 媒体内容块最小形状（官方工具输出的 { type: 'media', data, mediaType } 块） */
export interface ToolResultMediaBlockShape {
  /** 块类型（仅 type 为 media 的块参与预处理，其余块原样保留） */
  type: string;
  /** base64 图片载荷（兼容 data URL 前缀） */
  data?: string;
  /** 媒体 MIME 类型 */
  mediaType?: string;
}

/** 媒体块批量预处理结果 */
export interface ToolResultMediaPreprocessResult<T extends ToolResultMediaBlockShape> {
  /** 预处理后的块数组（无变更时返回原引用） */
  blocks: T[];
  /** 统计信息 */
  stats: ToolResultImagePreprocessStats;
  /** 是否发生重编码替换 */
  changed: boolean;
}

/**
 * 出站媒体块预处理：对官方工具返回的 base64 媒体块按 provider 预算重编码。
 *
 * 超预算图片在进入模型可见消息前压缩（不透明转 JPEG / 透明转 WebP），
 * 预算内图片与文本块原样保留；解码或重编码失败保持原图不丢内容。
 *
 * @param blocks 待出站的模型可见内容块数组
 * @param preprocessor 图片预处理执行器
 * @param options provider 预算身份（决定单图原始字节上限与预处理目标）
 * @returns 替换后的块数组、统计与是否发生替换
 */
export async function preprocessToolResultMediaBlocks<T extends ToolResultMediaBlockShape>(
  blocks: T[],
  preprocessor: ToolResultImagePreprocessor,
  options: { providerIdentity: ProviderImageBudgetIdentity },
): Promise<ToolResultMediaPreprocessResult<T>> {
  const stats = createEmptyStats();
  if (!Array.isArray(blocks) || blocks.length === 0) {
    return { blocks, stats, changed: false };
  }
  const targetBytes = resolvePreprocessTargetBytes(undefined, options.providerIdentity);
  let changed = false;
  const nextBlocks: T[] = [];
  for (const block of blocks) {
    if (block.type !== 'media') {
      nextBlocks.push(block);
      continue;
    }
    stats.total += 1;
    const raw = decodeImageBytes(block.data);
    if (!raw) {
      stats.failed += 1;
      nextBlocks.push(block);
      continue;
    }
    stats.inputBytes += raw.length;
    if (raw.length <= targetBytes) {
      stats.skipped += 1;
      stats.outputBytes += raw.length;
      nextBlocks.push(block);
      continue;
    }
    let result: ImagePreprocessResult;
    try {
      result = await preprocessor(raw, { providerIdentity: options.providerIdentity });
    } catch {
      stats.failed += 1;
      stats.outputBytes += raw.length;
      nextBlocks.push(block);
      continue;
    }
    if (!result.ok) {
      stats.failed += 1;
      stats.outputBytes += raw.length;
      nextBlocks.push(block);
      continue;
    }
    stats.processed += 1;
    stats.outputBytes += result.buffer.length;
    changed = true;
    nextBlocks.push({
      ...block,
      data: result.buffer.toString('base64'),
      mediaType: result.mimeType,
    });
  }
  return {
    blocks: changed ? nextBlocks : blocks,
    stats,
    changed,
  };
}
