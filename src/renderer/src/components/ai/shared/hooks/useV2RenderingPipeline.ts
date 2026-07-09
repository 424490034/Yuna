/**
 * V2 聊天渲染管线。
 *
 * 将 DB 托管的 uiMessages 与流式执行 overlay 合并为 mergedPartsMap —
 * 由 Messages / PartsProvider 消费。独立于 V2ChatContent 中的发送流，
 * 保持"渲染"与"操作"两个关注点分离。
 *
 * 来源：
 *   - uiMessages — DB 真相（从 useTopicMessages 传入）
 *   - streamingOverlay — 活跃执行中的流式 parts
 *   （按关联消息 ID 索引，由 ExecutionStreamCollector 填充）
 *   - mergedPartsMap — 合并后输出，由 PartsProvider 消费
 *   - projectedMessages — 投影层，为每条消息注入 topicId/model 上下文
 *   - translationMap — 翻译覆盖层，将翻译内容合并为 data-translation parts
 */

import type { YuanMessagePart } from '../types/parts';
import type { YuanUIMessage } from '../types/message';
import { useMemo } from 'react';

// info 渲染器投影消息（包含完整上下文）
export interface ProjectedMessage {
  // info 原始消息
  message: YuanUIMessage;
  // info 话题 ID
  topicId: string;
  // info 模型信息（assistant 消息）
  model?: {
    id: string;
    provider: string;
  };
}

// info 翻译内容
export interface TranslatedContent {
  // info 源文本
  sourceText: string;
  // info 翻译文本
  translatedText: string;
  // info 目标语言
  targetLang: string;
}

// info 投影缓存（WeakMap 避免内存泄漏，同一 YuanUIMessage 引用复用结果）
const projectedCache = new WeakMap<YuanUIMessage, ProjectedMessage>();

// info uiToMessage 投影转换（带 WeakMap 缓存）
function uiToMessage(
  uiMsg: YuanUIMessage,
  topicId: string,
  modelId?: string,
): ProjectedMessage {
  // info 检查缓存命中
  const cached = projectedCache.get(uiMsg);
  if (cached && cached.topicId === topicId) {
    return cached;
  }
  // info 创建投影对象
  const projected: ProjectedMessage = {
    message: uiMsg,
    topicId,
    model: modelId ? { id: modelId, provider: '' } : undefined,
  };
  projectedCache.set(uiMsg, projected);
  return projected;
}

/** useV2RenderingPipeline 的入参类型 */
export interface UseV2RenderingPipelineParams {
  /** DB 中的 UI 消息列表 */
  uiMessages: YuanUIMessage[];
  /** 流式执行覆盖层（消息 ID → 实时 parts） */
  streamingOverlay?: Record<string, YuanMessagePart[]>;
  /** 话题 ID（用于 projectedMessages 投影） */
  topicId: string;
  /** 当前选中模型 ID（用于 projectedMessages 注入） */
  selectedModelId?: string;
  /** 翻译覆盖层 Map（消息 ID → 翻译内容） */
  translationMap?: Map<string, TranslatedContent>;
}

/** useV2RenderingPipeline 的返回值类型 */
export interface V2RenderingPipelineResult {
  /** 合并后的 parts 映射：消息 ID → YuanMessagePart[] */
  mergedPartsMap: Record<string, YuanMessagePart[]>;
  /** 投影消息列表（含 topicId/model 上下文） */
  projectedMessages: ProjectedMessage[];
}

/**
 * V2 渲染管线 — 合并 DB parts、流式 overlay 与翻译覆盖层。
 *
 * @param params - 渲染管线参数
 */
export function useV2RenderingPipeline(
  params: UseV2RenderingPipelineParams,
): V2RenderingPipelineResult;
// info 兼容旧签名（无 topicId 时）
export function useV2RenderingPipeline(
  uiMessagesOrParams: YuanUIMessage[] | UseV2RenderingPipelineParams,
  streamingOverlay?: Record<string, YuanMessagePart[]>,
): V2RenderingPipelineResult {
  // info 参数归一化：支持对象入参和旧签名
  const {
    uiMessages,
    streamingOverlay: overlay = {},
    topicId = '',
    selectedModelId,
    translationMap,
  } = Array.isArray(uiMessagesOrParams)
    ? { uiMessages: uiMessagesOrParams, streamingOverlay: streamingOverlay ?? {} }
    : { ...uiMessagesOrParams, streamingOverlay: uiMessagesOrParams.streamingOverlay ?? {} };

  // info 合并 DB parts 与流式 overlay — overlay 存在且非空时覆盖 DB parts
  const mergedPartsMap = useMemo<Record<string, YuanMessagePart[]>>(() => {
    const next: Record<string, YuanMessagePart[]> = {};

    // info 第一遍：填充 DB parts
    for (const m of uiMessages) {
      next[m.id] = (m.parts ?? []) as YuanMessagePart[];
    }

    // info 第二遍：流式 overlay 覆盖（仅当有内容时）
    for (const messageId of Object.keys(next)) {
      const live = overlay[messageId];
      if (live?.length) {
        next[messageId] = live;
      }
    }

    // info 第三遍：合并翻译覆盖层（追加 data-translation parts）
    if (translationMap && translationMap.size > 0) {
      for (const [messageId, translation] of translationMap) {
        const existingParts = next[messageId];
        if (existingParts) {
          next[messageId] = [
            ...existingParts,
            {
              type: 'data-translation' as YuanMessagePart['type'],
              sourceText: translation.sourceText,
              translatedText: translation.translatedText,
              targetLang: translation.targetLang,
            } as unknown as YuanMessagePart,
          ];
        }
      }
    }

    return next;
  }, [uiMessages, overlay, translationMap]);

  // info 构建 projectedMessages 投影列表（含 WeakMap 缓存）
  const projectedMessages = useMemo<ProjectedMessage[]>(
    () => uiMessages.map((m) => uiToMessage(m, topicId, selectedModelId)),
    [uiMessages, topicId, selectedModelId],
  );

  return { mergedPartsMap, projectedMessages };
}