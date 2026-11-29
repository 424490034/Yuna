/**
 * petChatFlatten — 桌宠助手内容扁平化（结构化 JSON 包络不外泄，纯文本原样返回）。
 *
 * 落库助手消息可能是 `_asyncAssistant` JSON 包络、{content} 包裹或数组节点，
 * 气泡只消费可读正文，工具轨迹与协议字段不进入展示。
 */
import {
  isStructuredAssistantMessage,
  parseAgentAssistantPayload,
  parseAgentAssistantPayloadRepaired,
} from '../../../../../../packages/ide/src/features/yuna/utils/agentStructuredMessage';

/** 折叠多余空行（段内换行保留，首尾空白裁掉） */
const normalizeFlattenedText = (text: string): string => text.replace(/\n[ \t]+\n/g, '\n\n').trim();

/** 递归展平任意内容节点（string / 文本块 / content 包裹 / 数组 / 结构化包络） */
const flattenContentNode = (value: unknown, depth: number): string => {
  if (depth > 8 || value === null || value === undefined) {
    return '';
  }
  if (typeof value === 'string') {
    /** 文本原文 */
    const content = value.trim();
    if (!content) {
      return '';
    }
    // info 结构化包络（_asyncAssistant）逐块展平，工具块不产出正文
    if (isStructuredAssistantMessage(content)) {
      const payload =
        parseAgentAssistantPayload(content) ?? parseAgentAssistantPayloadRepaired(content);
      return payload ? flattenContentNode(payload.parts, depth + 1) : '';
    }
    return content;
  }
  if (Array.isArray(value)) {
    return value.map((item) => flattenContentNode(item, depth + 1)).join('');
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    // info 文本块 {type:'text', text}
    if (typeof record.text === 'string') {
      return record.text;
    }
    // info 结构化包络或 {content} 包裹形态
    if (record.parts !== undefined) {
      return flattenContentNode(record.parts, depth + 1);
    }
    if (record.content !== undefined) {
      return flattenContentNode(record.content, depth + 1);
    }
  }
  return '';
};

/** 助手内容扁平化为可读纯文本（结构化 JSON 包络不外泄，纯文本原样返回） */
export const flattenAssistantContent = (raw: unknown): string =>
  normalizeFlattenedText(flattenContentNode(raw, 0));
