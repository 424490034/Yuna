/**
 * 助手消息朗读文本提取
 *
 * 与渲染层保持同一套切分逻辑：agent/plan 模式收在「正在分析…」壳内的过程叙述
 * （preflight 区）与思考块不朗读，只朗读 assistant 气泡外显正文（outcome 区）；
 * 非协议消息（ask/debug 等整段直出）全文朗读。
 */

import {
  assistantMessageUsesAgentToolProtocol,
  segmentAssistantContentUnified,
} from './agentChatSegments';
import type { AssistantSegment } from './agentChatSegments';
import { splitPreflightAndOutcome, type RenderUnit } from './preflightSplit';
import { stripThinkTags } from './thinkTagFilter';

/** 可朗读的正文段落类型：markdown 文本；其余（工具卡/活动行/思考块等）均为过程内容 */
type SpeakableSegment = Extract<AssistantSegment, { type: 'markdown' }>;

/**
 * 提取助手消息中「外显正文」的朗读文本
 *
 * @param content 助手消息原文（可能是结构化 JSON 包络或内嵌 XML 协议）
 * @returns 仅供朗读的正文文本；纯过程轮返回空串（不朗读）
 */
export function buildAssistantSpeakText(content: string): string {
  if (!content || !content.trim()) {
    return '';
  }
  // info 非协议消息整段直出：仅剥离思考标签后全文朗读
  if (!assistantMessageUsesAgentToolProtocol(content)) {
    return stripThinkTags(content).trim();
  }
  // info 先按 thinking 分组聚合为渲染单元（与 ChatMarkdown 同构），再切分 outcome 区
  const segments = segmentAssistantContentUnified(content);
  const units: RenderUnit[] = [];
  for (const seg of segments) {
    if (seg.type !== 'thinking') {
      units.push(seg);
      continue;
    }
    const last = units[units.length - 1];
    if (last?.type === 'thinking_group') {
      last.chunks.push(seg);
    } else {
      units.push({ type: 'thinking_group', chunks: [seg] });
    }
  }
  const { outcome } = splitPreflightAndOutcome(units, { liveTurn: false });
  // info outcome 区与 assistant 气泡外显内容一致：拼接其中 markdown 文本（工具卡/思考块天然排除）
  const spoken = outcome
    .filter((unit): unit is SpeakableSegment => unit.type === 'markdown')
    .map((unit) => unit.text.trim())
    .filter((text) => text.length > 0)
    .join('\n\n');
  return stripThinkTags(spoken).trim();
}
