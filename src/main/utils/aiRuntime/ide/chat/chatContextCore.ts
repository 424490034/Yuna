/**
 * chatContextCore — IDE 内置 agent 上下文治理纯核心（洋葱圈 Core 层）
 * 参考 Async toolResultBudget/conversationCompress：
 * 1. 单轮工具结果字符预算（超限的历史结果替换为占位摘要）
 * 2. 历史消息 token 估算与压缩（从最旧开始替换为系统摘要标记）
 */

import { parseAgentAssistantPayload, budgetToolResults, stringifyAgentAssistantPayload } from './structuredAssistantCore';

/** 单轮工具结果预算（字符；0/负数 = 不限制） */
const DEFAULT_TURN_TOOL_RESULT_BUDGET_CHARS = 40_000;

/**
 * 提取 assistant 文本中的 tool_result 标记（与 ideChatService 落库格式一致）
 */
export function extractToolResultRanges(
  content: string,
): Array<{ start: number; end: number; tool: string; body: string }> {
  const ranges: Array<{ start: number; end: number; tool: string; body: string }> = [];
  const re = /<tool_result tool="([^"]*)" success="([^"]*)">([\s\S]*?)<\/tool_result>\n?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(content)) !== null) {
    ranges.push({ start: m.index, end: m.index + m[0].length, tool: m[1], body: m[3] });
  }
  return ranges;
}

/**
 * 对历史 assistant 消息应用工具结果预算：
 * 总量超预算时从最旧的结果开始替换为占位摘要（最新一轮结果始终保留）
 * @returns 替换后的消息内容（无超限时原样返回）
 */
export function applyTurnToolResultBudget(
  assistantContent: string,
  budgetChars: number = DEFAULT_TURN_TOOL_RESULT_BUDGET_CHARS,
): string {
  if (budgetChars <= 0) {
    return assistantContent;
  }
  // info 双格式预算：结构化 JSON 消息走 parts 裁剪（与渲染层语义对齐），旧文本消息回退 XML 正则区间替换
  const parsed = parseAgentAssistantPayload(assistantContent);
  if (parsed) {
    const budgeted = budgetToolResults(parsed, budgetChars);
    if (budgeted !== parsed) {
      return stringifyAgentAssistantPayload(budgeted);
    }
    return assistantContent;
  }
  const ranges = extractToolResultRanges(assistantContent);
  const totalResultChars = ranges.reduce((acc, r) => acc + r.body.length, 0);
  if (totalResultChars <= budgetChars || ranges.length === 0) {
    return assistantContent;
  }
  // info 从最旧开始替换直至满足预算（最后一个结果视为本轮最新，保留）
  let excess = totalResultChars - budgetChars;
  let out = '';
  let cursor = 0;
  for (let i = 0; i < ranges.length; i += 1) {
    const r = ranges[i];
    const isLast = i === ranges.length - 1;
    if (!isLast && excess > 0) {
      const placeholder = `<tool_result tool="${r.tool}" success="(budget-trimmed)">（早期工具结果已按预算裁剪，原内容 ${r.body.length} 字符）</tool_result>\n`;
      out += assistantContent.slice(cursor, r.start) + placeholder;
      excess -= r.body.length;
    } else {
      out += assistantContent.slice(cursor, r.end);
    }
    cursor = r.end;
  }
  out += assistantContent.slice(cursor);
  return out;
}

/**
 * 历史压缩判定：估算字符数超过预算时返回需压缩的最旧消息条数
 * （保留最近 keepRecent 条；压缩即从历史中丢弃，由调用方注入摘要行）
 */
export function computeHistoryCompaction(
  charCounts: number[],
  budgetChars: number,
  keepRecent: number,
): { compactCount: number; estimatedChars: number } {
  const estimatedChars = charCounts.reduce((a, b) => a + b, 0);
  if (estimatedChars <= budgetChars || charCounts.length <= keepRecent) {
    return { compactCount: 0, estimatedChars };
  }
  // info 从最旧开始累计，保留最近 keepRecent 条不被压缩
  let acc = 0;
  let compactCount = 0;
  for (let i = 0; i < charCounts.length - keepRecent; i += 1) {
    acc += charCounts[i];
    compactCount += 1;
    // info 移除到预算内即停
    if (estimatedChars - acc <= budgetChars) {
      break;
    }
  }
  return { compactCount, estimatedChars };
}
