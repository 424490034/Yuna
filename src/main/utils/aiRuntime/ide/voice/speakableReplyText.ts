// info 朗读文本提取：从助手回复中提取对外展示正文（跳过分析过程与思考块）

import {
  isStructuredAssistantMessage,
  parseAgentAssistantPayload,
  parseAgentAssistantPayloadRepaired,
  type AgentAssistantPart,
} from '../chat/structuredAssistantCore';

/** 工具结果正文是否包含 begin_outcome 切分标记（渲染层 outcome 切分同口径） */
function isBeginOutcomeTool(part: AgentAssistantPart): boolean {
  return part.type === 'tool' && part.name === 'begin_outcome';
}

/** 旧版内嵌 XML 工具协议标记（tool_call / tool_result 成对出现于正文） */
const LEGACY_XML_TOOL_RE =
  /<tool_call\s+tool="[^"]*"[^>]*>[\s\S]*?<\/tool_call>|<tool_result\s+tool="[^"]*"[^>]*>[\s\S]*?<\/tool_result>/gi;

/**
 * 旧版内嵌 XML 协议消息的朗读正文提取：
 * 含协议标记时，去掉全部工具标记，再取末尾工具块之后的收尾文本（与结构化路径同一语义）；
 * 纯文本消息原样返回。
 */
function extractLegacyXmlSpeakableText(raw: string): string {
  if (!/<tool_(call|result)\s/i.test(raw)) {
    return raw;
  }
  // info 先整体移除工具标记，再从末尾回扫连续非空文本行作为收尾正文
  const stripped = raw.replace(LEGACY_XML_TOOL_RE, '\n');
  const lines = stripped.split('\n');
  let end = lines.length;
  while (end > 0 && !lines[end - 1]!.trim()) {
    end--;
  }
  let start = end;
  while (start > 0 && lines[start - 1]!.trim()) {
    start--;
  }
  return lines.slice(start, end).join('\n');
}

/**
 * 从结构化载荷提取朗读正文：
 * - 存在 begin_outcome 标记：取其后所有 text 块（与渲染层 outcome 区一致）；
 * - 无标记：取末尾工具块之后的连续 text 块（收尾总结），前面均为过程叙述；
 * - 纯文字轮：全部 text 块拼接（整段直出即外显全文）。
 * @param payload 结构化助手载荷
 * @returns 可朗读正文；纯工具轮返回空串
 */
function extractStructuredSpeakableText(payload: {
  parts: AgentAssistantPart[];
}): string {
  const parts = payload.parts;
  let start = -1;
  for (let i = 0; i < parts.length; i++) {
    if (isBeginOutcomeTool(parts[i]!)) {
      start = i;
      break;
    }
  }
  if (start === -1) {
    // info 无显式标记：从末尾向前回扫连续 text 块（首个工具块即过程/结果分界）
    start = parts.length;
    while (start > 0 && parts[start - 1]!.type === 'text') {
      start--;
    }
  } else {
    start++;
  }
  const texts: string[] = [];
  for (let i = start; i < parts.length; i++) {
    const part = parts[i]!;
    if (part.type === 'text' && part.text.trim()) {
      texts.push(part.text);
    }
  }
  return texts.join('\n\n').trim();
}

/**
 * 提取助手回复的可朗读正文（只读外显内容）：
 * 非结构化消息剥离思考标签后全文返回；结构化消息跳过分析过程与思考块（reasoning 不参与）。
 * @param raw 助手消息原文（快照落库格式）
 * @returns 朗读文本；无可朗读正文时为空串
 */
export function extractSpeakableAssistantText(raw: string): string {
  if (!raw || !raw.trim()) {
    return '';
  }
  if (!isStructuredAssistantMessage(raw)) {
    return stripThinkTags(extractLegacyXmlSpeakableText(raw)).trim();
  }
  const payload = parseAgentAssistantPayload(raw) ?? parseAgentAssistantPayloadRepaired(raw);
  if (!payload) {
    return '';
  }
  return stripThinkTags(extractStructuredSpeakableText(payload)).trim();
}

/** 思考标签剥离：覆盖完整成对与孤立闭合标签，剥离后折叠多余空行 */
function stripThinkTags(content: string): string {
  if (!content.includes('think')) {
    return content;
  }
  return content
    .replace(/<\s*think\s*>([\s\S]*?)<\s*\/\s*think\s*>/gi, '')
    .replace(/<\s*thinking\s*>([\s\S]*?)<\s*\/\s*thinking\s*>/gi, '')
    .replace(/^[\s\S]*?<\s*\/\s*think(?:ing)?\s*>/i, '')
    .replace(/<\s*\/\s*think(?:ing)?\s*>/gi, '')
    .replace(/<\s*think(?:ing)?\s*>/gi, '')
    .replace(/\n{3,}/g, '\n\n');
}
