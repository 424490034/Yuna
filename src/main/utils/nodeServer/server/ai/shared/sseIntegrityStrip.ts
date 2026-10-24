// info 思考完整性字段剥离 — 主进程出口（SSE/JSON 中继）不外带 provider 完整性标记
// info signature/redactedData 仅主进程历史回放消费，渲染侧只读 content/正文

import type { EdgeChatSseEvent } from '../../../../aiRuntime/agents/edge/types';

/**
 * 剥离 Edge think 事件上的思考完整性字段：
 * 有 signature/redactedData 时重建为仅含 content 的最小事件；无则原样返回（零拷贝）
 */
export function stripThinkIntegrityFields(event: EdgeChatSseEvent): EdgeChatSseEvent {
  if (event.type !== 'think') {
    return event;
  }
  if (event.signature === undefined && event.redactedData === undefined) {
    return event;
  }

  return { type: 'think', content: event.content };
}

/**
 * 剥离 SDK 流式分片上的思考完整性元数据（providerMetadata.anthropic 的 signature/redactedData）：
 * 中继到渲染侧的分片只保留文本增量；无相关字段时原样返回（零拷贝）
 */
export function stripSdkReasoningIntegrity<T>(value: T): T {
  const record = value as Record<string, unknown> | null;
  if (!record || typeof record !== 'object') {
    return value;
  }

  const metadata = record.providerMetadata as
    | Record<string, Record<string, unknown>>
    | undefined;
  const anthropic = metadata?.anthropic;
  if (
    !anthropic ||
    (!('signature' in anthropic) && !('redactedData' in anthropic))
  ) {
    return value;
  }

  const restAnthropic = { ...anthropic };
  delete restAnthropic.signature;
  delete restAnthropic.redactedData;

  return {
    ...record,
    providerMetadata: { ...metadata, anthropic: restAnthropic },
  } as T;
}
