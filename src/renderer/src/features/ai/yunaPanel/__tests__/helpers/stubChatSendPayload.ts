// info 测试桩：按 yuna 发送契约把 composer 片段转为 chat:send 载荷片段
import type { YunaPanelSendSegments } from '../../types';

// info 测试桩派生的 chat:send 结构化字段
export interface StubStructuredSendPayload {
  // info 用户消息结构化片段
  parts?: Array<Record<string, unknown>>;
  // info 知识库整库 id
  knowledgeBaseIds?: number[];
  // info 知识库文档项 id
  knowledgeItemIds?: string[];
}

// info 片段转 parts（字段映射与真实发送链路一致，覆盖知识库/文件/图片元数据）
function segmentsToParts(segments: YunaPanelSendSegments): Array<Record<string, unknown>> {
  const parts: Array<Record<string, unknown>> = [];
  for (const segment of segments) {
    if (segment.kind === 'text') {
      if (segment.text.length > 0) {
        parts.push({ kind: 'text', text: segment.text });
      }
      continue;
    }
    if (segment.kind === 'command') {
      parts.push({ kind: 'command', command: segment.command });
      continue;
    }
    if (segment.kind === 'skill') {
      parts.push({ kind: 'skill_invoke', slug: segment.slug, name: segment.name });
      continue;
    }
    if (segment.kind === 'knowledge_base') {
      parts.push({ kind: 'knowledge_base_ref', baseId: segment.baseId, name: segment.name });
      continue;
    }
    if (segment.kind === 'knowledge_item') {
      parts.push({
        kind: 'knowledge_item_ref',
        itemId: segment.itemId,
        baseId: segment.baseId,
        name: segment.name,
      });
      continue;
    }
    if (segment.kind === 'model_mention') {
      parts.push({ kind: 'model_mention_ref', selector: segment.selector, name: segment.name });
      continue;
    }
    if (segment.kind === 'file' && segment.imageMeta) {
      parts.push({
        kind: 'image_ref',
        relPath: segment.path,
        mimeType: segment.imageMeta.mimeType,
        sizeBytes: segment.imageMeta.sizeBytes,
        width: segment.imageMeta.width,
        height: segment.imageMeta.height,
        sha256: segment.imageMeta.sha256,
      });
      continue;
    }
    if (segment.kind !== 'file') {
      continue;
    }
    parts.push({
      kind: 'file_ref',
      relPath: segment.path,
      ...(segment.isDirectory ? { isDir: true } : {}),
      ...(segment.startLine != null
        ? { startLine: segment.startLine, endLine: segment.endLine ?? segment.startLine }
        : {}),
      ...(segment.rootKey ? { rootKey: segment.rootKey } : {}),
      ...(segment.label ? { label: segment.label } : {}),
    });
  }
  return parts;
}

// info 派生 chat:send 结构化字段（无片段时不附加任何字段）
export function buildStubStructuredSendPayload(
  segments: YunaPanelSendSegments | undefined,
): StubStructuredSendPayload {
  if (!segments || segments.length === 0) {
    return {};
  }
  const parts = segmentsToParts(segments);
  const knowledgeBaseIds = Array.from(
    new Set(
      parts
        .filter((part) => part.kind === 'knowledge_base_ref')
        .map((part) => Number(part.baseId)),
    ),
  );
  const knowledgeItemIds = parts
    .filter((part) => part.kind === 'knowledge_item_ref')
    .map((part) => String(part.itemId));
  return {
    ...(parts.length > 0 ? { parts } : {}),
    ...(knowledgeBaseIds.length > 0 ? { knowledgeBaseIds } : {}),
    ...(knowledgeItemIds.length > 0 ? { knowledgeItemIds } : {}),
  };
}
