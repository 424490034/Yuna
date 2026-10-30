// info 轮次思考落库提取：从结构化 assistant 载荷的 reasoning 块还原纯文本思考
import {
  parseAgentAssistantPayload,
  parseAgentAssistantPayloadRepaired,
} from './structuredAssistantCore';

// info 多块思考之间的可读分隔
const REASONING_BLOCK_SEPARATOR = '\n\n';

/**
 * 提取本轮思考纯文本（数据源为流事件累积的 reasoning 块，不包含正文/工具）。
 * 无 reasoning 字段（旧载荷或无思考轮）或仅脱敏块时返回 undefined，落库不写空字段。
 */
export function extractTurnThinking(structuredContent: string): string | undefined {
  const payload =
    parseAgentAssistantPayload(structuredContent) ??
    parseAgentAssistantPayloadRepaired(structuredContent);
  if (!payload?.reasoning?.length) {
    return undefined;
  }
  const text = payload.reasoning
    .map((block) => block.text)
    .filter((part) => part.trim().length > 0)
    .join(REASONING_BLOCK_SEPARATOR)
    .trim();
  return text || undefined;
}
