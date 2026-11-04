/**
 * 检查点锚点反查：从消息快照中定位最近一次成功的 checkpoint 工具调用所在 assistant 消息。
 * rewind 以该消息为锚点，保留检查点本身与同批工具结果，丢弃其后的探索记录。
 */

import { parseAgentAssistantPayload, parseAgentAssistantPayloadRepaired } from './structuredAssistantCore';

/** 锚点反查所需的最小消息视图 */
export interface CheckpointAnchorMessage {
  /** 消息 id（与会话 entry 相同） */
  id: string;
  /** 消息角色 */
  role: string;
  /** 持久化内容（结构化 JSON 协议原文） */
  content: string;
}

/** 判定消息内是否含成功的 checkpoint 工具块 */
function hasSuccessfulCheckpointPart(content: string): boolean {
  const payload =
    parseAgentAssistantPayload(content) ?? parseAgentAssistantPayloadRepaired(content);
  if (payload) {
    return payload.parts.some(
      (part) => part.type === 'tool' && part.name === 'checkpoint' && part.success !== false,
    );
  }
  // info 历史 XML 协议兜底：有 checkpoint 调用且没有失败结果即视为成功
  const hasXmlCall = /<tool_call\s+tool="checkpoint"[^>]*>/i.test(content);
  if (!hasXmlCall) {
    return false;
  }
  return !/<tool_result\s+tool="checkpoint"\s+success="false"/i.test(content);
}

/** 从尾部向前查找最近的 checkpoint 锚点消息 id（缺失返回 null） */
export function findCheckpointAnchorMessageId(
  messages: readonly CheckpointAnchorMessage[],
): string | null {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (!message || message.role !== 'assistant') {
      continue;
    }
    if (hasSuccessfulCheckpointPart(message.content)) {
      return message.id;
    }
  }
  return null;
}
