/**
 * ChannelAttachmentTurnBridge — 附件引用 → 轮次可见文本
 *
 * 读取 handler 摄取后写入 rawMetadata 的附件引用，生成模型可见的本地引用；
 * 未携带引用时返回 null，让线程执行器沿用既有文本降级。
 */

import type { InboundMessage } from './types';
import type { ChannelAttachmentRef } from './ChannelAttachmentIngestor';

// info 判断原始值是否为附件引用
function isAttachmentRef(value: unknown): value is ChannelAttachmentRef {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  if (record.kind === 'image_ref') {
    return typeof record.relPath === 'string' && typeof record.sha256 === 'string';
  }
  if (record.kind === 'file_ref') {
    return typeof record.relPath === 'string';
  }
  return false;
}

// info 读取消息中的附件引用
export function readChannelAttachmentRefs(
  rawMetadata: Record<string, unknown> | undefined,
): ChannelAttachmentRef[] {
  const raw = rawMetadata?.channelAttachments;
  if (!Array.isArray(raw)) return [];
  return raw.filter(isAttachmentRef);
}

// info 格式化单个附件引用
function formatAttachmentRef(ref: ChannelAttachmentRef): string {
  return ref.kind === 'image_ref'
    ? `[图片附件: ${ref.relPath}]`
    : `[文件附件: ${ref.relPath}]`;
}

// info 生成轮次附件文本；无引用时返回 null
export async function ingestChannelAttachmentsForTurn(
  message: InboundMessage,
): Promise<string | null> {
  const refs = readChannelAttachmentRefs(message.rawMetadata);
  if (refs.length === 0) return null;
  return refs.map(formatAttachmentRef).join('\n');
}
