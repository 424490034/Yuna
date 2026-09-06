/**
 * chatContextCore — IDE 内置 agent 上下文治理纯核心（洋葱圈 Core 层）
 * 参考 Async toolResultBudget/conversationCompress：
 * 1. 单轮工具结果字符预算（超限的历史结果替换为占位摘要）
 * 2. 历史消息 token 估算与压缩（从最旧开始替换为系统摘要标记）
 */

import {
  isStructuredAssistantMessage,
  parseAgentAssistantPayload,
  budgetToolResults,
  stringifyAgentAssistantPayload,
} from './structuredAssistantCore';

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

/** 压缩处理的历史条目最小形状（与 IdeChatHistoryItem 结构对齐） */
export interface CompactHistoryItem {
  role: 'user' | 'assistant';
  content: string;
  parts?: unknown[];
}

/** 三级压缩结果 */
export interface CompactResult {
  /** 压缩后的发往模型历史 */
  items: CompactHistoryItem[];
  /** 实际执行的压缩级别（none=未触发 / budget=预算裁剪后已达标 / summary=摘要替换 / fallback=丢最旧） */
  level: 'none' | 'budget' | 'summary' | 'fallback';
  /** summary 级别：被摘要替换的消息区间终点（按原始 history 索引），供 compactState 基线 */
  summarizedUpTo?: number;
}

/** L1 收紧裁剪的最小单轮预算（字符；对半收紧到此为止） */
const TURN_TOOL_RESULT_BUDGET_FLOOR_CHARS = 200;

/** 历史消息摘要渲染默认单消息字符上限 */
const SUMMARY_MESSAGE_MAX_CHARS = 4000;

/** 历史消息摘要渲染默认工具结果片段长度 */
const SUMMARY_TOOL_SNIP_CHARS = 900;

/**
 * 历史消息 token 估算（chars/4 启发式；与渲染层 contextMeterFormat 同口径）
 */
export function estimateHistoryTokens(items: Array<{ role: string; content: string }>): number {
  const totalChars = items.reduce((acc, h) => acc + h.content.length, 0);
  return Math.ceil(totalChars / 4);
}

/**
 * 三级上下文压缩（纯函数；不修改输入数组，落库原文由调用方保证不变）：
 * 0. 常规单轮工具结果预算（P1 行为保留：未压缩也裁剪超长结果正文，无变化时保持原引用）
 * L1 microcompact：估算超限时对压缩区间（recentKeep 条除外）逐步收紧单轮预算
 * L2 summary：summaryText 非空时将被压缩区间（0..len-recentKeep）替换为单条 user 摘要消息
 * L3 fallback：丢最旧直到达标（recentKeep 条除外），注入压缩标记说明
 * @param history 原始历史（只读，不做任何修改）
 * @param options.tokenLimit 发往模型历史的 token 上限
 * @param options.recentKeep 始终保留原文的最近消息条数
 * @param options.summaryText L2 摘要文本（null/空串时跳过 L2 直接 L3）
 */
export function compactHistoryForSend(
  history: CompactHistoryItem[],
  options: { tokenLimit: number; recentKeep: number; summaryText?: string | null },
): CompactResult {
  const { tokenLimit, recentKeep, summaryText } = options;
  // info 空历史或保留窗口覆盖全部：不压缩原样返回
  if (history.length === 0 || history.length <= recentKeep) {
    return { items: history, level: 'none' };
  }
  // info 常规单轮工具结果预算：超长结果正文裁剪（无变化保持原引用，满足"原样"语义）
  let base = history;
  for (let i = 0; i < base.length; i += 1) {
    const h = base[i];
    if (h.role !== 'assistant') {
      continue;
    }
    const trimmed = applyTurnToolResultBudget(h.content);
    if (trimmed !== h.content) {
      if (base === history) {
        base = [...base];
      }
      base[i] = { ...h, content: trimmed };
    }
  }
  // info 未超限：常规预算处理即为终点（不算压缩级别）
  if (estimateHistoryTokens(base) <= tokenLimit) {
    return { items: base, level: 'none' };
  }
  // info 压缩区间终点（此索引及之后为保留原文的最近 recentKeep 条）
  const keepStart = history.length - recentKeep;
  // info L1 microcompact：对压缩区间的 assistant 消息逐步收紧单轮工具结果预算（对半递减）
  let tightened = base;
  let budgetChars = DEFAULT_TURN_TOOL_RESULT_BUDGET_CHARS;
  while (budgetChars > TURN_TOOL_RESULT_BUDGET_FLOOR_CHARS) {
    budgetChars = Math.max(TURN_TOOL_RESULT_BUDGET_FLOOR_CHARS, Math.floor(budgetChars / 2));
    let roundChanged = false;
    const next = tightened.slice();
    for (let i = 0; i < keepStart; i += 1) {
      const h = next[i];
      if (h.role !== 'assistant') {
        continue;
      }
      const trimmed = applyTurnToolResultBudget(h.content, budgetChars);
      if (trimmed !== h.content) {
        next[i] = { ...h, content: trimmed };
        roundChanged = true;
      }
    }
    if (roundChanged) {
      tightened = next;
      // info 收紧后达标：L1 即为终点
      if (estimateHistoryTokens(tightened) <= tokenLimit) {
        return { items: tightened, level: 'budget' };
      }
    }
  }
  // info L2 summary：摘要文本非空时压缩区间替换为单条 user 摘要消息（保留区间原文不动）
  const summary = typeof summaryText === 'string' ? summaryText.trim() : '';
  if (summary) {
    const summaryItem: CompactHistoryItem = {
      role: 'user',
      content: `[历史摘要]\n${summary}`,
    };
    return {
      items: [summaryItem, ...tightened.slice(keepStart)],
      level: 'summary',
      summarizedUpTo: keepStart - 1,
    };
  }
  // info L3 fallback：丢最旧直到 token 达标（不越过保留区间），注入压缩标记说明
  let compactCount = 0;
  let remaining = estimateHistoryTokens(tightened);
  for (let i = 0; i < keepStart; i += 1) {
    remaining -= Math.ceil(tightened[i].content.length / 4);
    compactCount += 1;
    // info 移除到预算内即停
    if (remaining <= tokenLimit) {
      break;
    }
  }
  const dropped = tightened.slice(0, compactCount);
  const droppedChars = dropped.reduce((acc, h) => acc + h.content.length, 0);
  const marker: CompactHistoryItem = {
    role: 'user',
    content:
      `[CONTEXT COMPACTION] 更早的 ${compactCount} 条历史消息（约 ${droppedChars} 字符）已按上下文预算压缩省略；` +
      '关键结论已在后续对话中体现，如需引用请向用户确认。',
  };
  return { items: [marker, ...tightened.slice(compactCount)], level: 'fallback' };
}

/** 将旧 XML 协议助手消息折叠为摘要友好的一行式工具描述 */
function formatLegacyAssistantXmlForSummary(
  content: string,
  maxChars: number,
  toolSnip: number,
): string {
  let s = content.replace(
    /<tool_result\s+tool="([^"]+)"\s+success="([^"]+)">([\s\S]*?)<\/tool_result>/gi,
    (_m: string, name: string, succ: string, body: string) => {
      const flat = String(body).replace(/\s+/g, ' ').trim();
      const sn = flat.length > toolSnip ? `${flat.slice(0, toolSnip)}…` : flat;
      return `\n[tool ${name} succ=${succ}] ${sn}`;
    },
  );
  s = s.replace(/<tool_call\s+tool="([^"]+)"[^>]*>[\s\S]*?<\/tool_call>/gi, '\n[call $1]');
  return s.trim().slice(0, maxChars);
}

/**
 * 消息展开为摘要友好文本：结构化助手保留语义行（说了什么/调用了哪些工具），
 * XML 协议助手折叠工具标记，其余原样截断——避免把原始传输格式直接喂给摘要模型
 */
export function formatMessageForSummary(
  role: string,
  content: string,
  opts?: { maxChars?: number; toolSnip?: number },
): string {
  const maxChars = opts?.maxChars ?? SUMMARY_MESSAGE_MAX_CHARS;
  const toolSnip = opts?.toolSnip ?? SUMMARY_TOOL_SNIP_CHARS;
  const head = `[${role.toUpperCase()}]`;
  if (role === 'assistant' && isStructuredAssistantMessage(content)) {
    const p = parseAgentAssistantPayload(content);
    if (!p) {
      return `${head}: ${content}`.slice(0, maxChars);
    }
    const lines: string[] = [];
    let budget = maxChars;
    for (const part of p.parts) {
      if (budget <= 0) {
        break;
      }
      if (part.type === 'text') {
        const t = part.text.trim();
        if (!t) {
          continue;
        }
        const slice = t.length > budget ? `${t.slice(0, budget)}…` : t;
        lines.push(slice);
        budget -= slice.length + 1;
      } else {
        const st = part.success ? 'ok' : 'fail';
        const flat = part.result.replace(/\s+/g, ' ').trim();
        const body = flat.length > toolSnip ? `${flat.slice(0, toolSnip)}…` : flat;
        const line = `[tool ${part.name} ${st}] ${body}`;
        lines.push(line);
        budget -= line.length + 1;
      }
    }
    return `${head}:\n${lines.join('\n')}`.slice(0, maxChars);
  }
  if (role === 'assistant' && (content.includes('<tool_call') || content.includes('<tool_result'))) {
    const inner = formatLegacyAssistantXmlForSummary(
      content,
      Math.max(200, maxChars - head.length - 4),
      toolSnip,
    );
    return `${head}:\n${inner}`.slice(0, maxChars);
  }
  return `${head}: ${content}`.slice(0, maxChars);
}
