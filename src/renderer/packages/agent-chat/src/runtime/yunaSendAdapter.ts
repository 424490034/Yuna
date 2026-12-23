// info 四入口统一发送适配：文本与结构化片段同口径，无片段时回退纯文本
import type { YunaChatEditResend, YunaPanelSendSegments } from './types';

// info 归一化后的发送请求
export interface YunaSendRequest {
  // info 发送文本（已去除首尾空白）
  text: string;
  // info 结构化片段（含知识库/文件/图片元数据；无片段时省略）
  segments?: YunaPanelSendSegments;
}

// info 宿主发送签名（与 YunaPanelChatSource.sendMessage 同口径）
export type YunaChatSend = (
  text: string,
  modelId?: string,
  segments?: YunaPanelSendSegments,
) => void | Promise<void>;

// info 归一化发送请求：文本为空返回 null，纯文本片段回退纯文本，结构化片段原样复制
export function buildYunaSendRequest(
  text: string,
  segments?: YunaPanelSendSegments,
): YunaSendRequest | null {
  const trimmed = text.trim();
  if (!trimmed) {
    return null;
  }
  // info 仅含文本片段时无需结构化载荷，保持旧内核纯文本发送行为
  const hasStructuredSegment = segments?.some((segment) => segment.kind !== 'text') ?? false;
  if (!segments || !hasStructuredSegment) {
    return { text: trimmed };
  }
  return { text: trimmed, segments: [...segments] };
}

// info 调用宿主发送：无片段时保持原两参/一参调用，避免改变旧内核行为
export function dispatchYunaSend(
  send: YunaChatSend,
  request: YunaSendRequest,
  modelId?: string,
): void | Promise<void> {
  if (request.segments) {
    return modelId
      ? send(request.text, modelId, request.segments)
      : send(request.text, undefined, request.segments);
  }
  return modelId ? send(request.text, modelId) : send(request.text);
}

// info 编辑重发分发：锚点随请求透传，片段与模型按需携带
export function dispatchYunaEditResend(
  editResend: YunaChatEditResend,
  visibleIndex: number,
  request: YunaSendRequest,
  modelId?: string,
): void | Promise<void> {
  if (request.segments) {
    return modelId
      ? editResend(visibleIndex, request.text, modelId, request.segments)
      : editResend(visibleIndex, request.text, undefined, request.segments);
  }
  return modelId
    ? editResend(visibleIndex, request.text, modelId)
    : editResend(visibleIndex, request.text);
}
