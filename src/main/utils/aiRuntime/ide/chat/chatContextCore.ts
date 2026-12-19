/**
 * chatContextCore — IDE 内置 agent 上下文治理纯核心（洋葱圈 Core 层）
 * 参考 Yuna toolResultBudget/conversationCompress：
 * 1. 单轮工具结果字符预算（超限的历史结果替换为占位摘要）
 * 2. 跨轮工具结果 token 总预算（压缩区内合计不超过有效窗口 × 15%，从最旧整条替换）
 * 3. 历史消息 token 估算与压缩（从最旧开始替换为系统摘要标记）
 * 4. superseded read 裁剪（压缩已触发时同路径旧读结果替换为短占位，与 IDE supersede 语义一致）
 */

import {
  isStructuredAssistantMessage,
  parseAgentAssistantPayload,
  budgetToolResults,
  stringifyAgentAssistantPayload,
  type AgentAssistantPayload,
} from './structuredAssistantCore';
// info token 估算委托共享核心，主进程与渲染层统一 CJK 口径
import { estimateTextTokens as estimateSharedTextTokens } from '../../../../../shared/ai/tokenCore';
// info 手动压缩无操作原因（供 /compact 精确回显，不再把任何 no-op 归因为阈值）
import type { CompactionNoOpReason } from './compactCommandCore';
// info 预算裁剪工具保护（内部引用读取 / 不可重现结果不裁剪；匹配器为整工具名或谓词两种形态）
import {
  DEFAULT_PROTECTED_TRIM_MATCHERS,
  isProtectedTrimResult,
} from './toolTrimGuardCore';
// info 无用结果置空判定（protectedResult 在轮内裁剪 elide 决策点消费；计划读保护经该入口接线）
import { shouldElideUselessResult } from './compactionGuardCore';
// info 压缩预算一次预扫：各裁剪阶段仅重算变更条目，避免重复全量分词
import { createCompactionTokenBudget } from './compactionBudgetCore';
// info 计划相关工具结果保护（计划族工具/计划路径读取/计划路径命令产物）
import { isPlanProtectedToolResult } from './planProtectedResultCore';
// info AI SDK 消息类型（仅类型导入；轮内 step 边界裁剪作用于 ModelMessage 形态）
import type { ModelMessage } from 'ai';
// info @import 路径解析与 home 基准（纯路径运算 + 环境读取；文件 IO 经 loader 注入）
import path from 'node:path';
import os from 'node:os';
// info 模型家族上下文窗口启发式 + 压缩阈值算法（与渲染层计量条共用同一口径）
import { computeEffectiveWindowTokens, heuristicContextWindowTokens } from '../../../../../shared/ai/ideContextWindow';
// info 压缩阈值三件套（预留/有效窗口/触发上限）定义在共享模块，此处原路径 re-export 保持既有调用方不变
export {
  computeCompactTokenLimit,
  computeEffectiveWindowTokens,
  computeReserveTokens,
  DEFAULT_RESERVE_TOKENS,
  RESERVE_WINDOW_RATIO,
} from '../../../../../shared/ai/ideContextWindow';

/**
 * 单轮工具结果预算（字符；0/负数 = 不限制）
 * info 160k 字符 ≈ 40k token：与工具输出保护窗口同口径，避免把正常 read 结果过早截断
 */
const DEFAULT_TURN_TOOL_RESULT_BUDGET_CHARS = 160_000;

/** 最近工具输出保护窗口（token）：与工具输出保护窗口同口径，窗口内不裁 */
export const PROTECT_RECENT_TOOL_TOKENS = 40_000;

/** 单次裁剪的最小净收益（token）：收益不足时保持原样，避免无意义改写前缀 */
export const MIN_PRUNE_SAVINGS_TOKENS = 20_000;

/**
 * 最新工具结果单条硬上限（字符）：定义在 structuredAssistantCore（底层），此处 re-export
 */
export { LAST_TOOL_RESULT_MAX_CHARS } from './structuredAssistantCore';
import { LAST_TOOL_RESULT_MAX_CHARS, middleTruncateToolResult } from './structuredAssistantCore';
// info 结构化 assistant 载荷内图片外置前缀（估算时识别已外置引用，按文本而非图片计价）
import { EXTERNALIZED_IMAGE_REF_PREFIX } from './assistantPayloadSpillCore';
// info 统一计量门面（按编码族路由到精确/近似/校准层；缺省上下文时回退字符级启发式）
import { countTextTokens, countTokensSync } from './tokenizer/tokenizerFacade';
// info provider/model 图片计价规则解析（未知 provider 回退既有固定档）
import {
  resolveUnknownImageTokens,
  type ImageTokenTarget,
} from '../../core/imageTokensCore';
// 确定性工具结果中段裁剪（无模型第一档：保留头尾与完整路径/恢复指引，Unicode code point 计数）
import {
  pruneToolResultContentBlocks,
  pruneToolResultText,
  hasToolResultPruneMarker,
  type ToolResultPruneConfig,
} from './toolResultDeterministicPruneCore';

/** 最新结果截断（保留首尾，含标注总长恒 ≤ maxChars，保证重复压缩幂等与 prompt cache 前缀稳定） */
function tailTruncateResult(_tool: string, body: string, maxChars: number): string {
  return middleTruncateToolResult(body, maxChars);
}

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

/** 单轮工具结果预算可选项 */
export interface TurnToolResultBudgetOptions {
  /**
   * 确定性中段裁剪开关：开启后在预算判定前对超阈值结果保留首尾、中段替换为固定标记
   * （无模型第一档，幂等；缺省启用默认档 8192/4096/1024，传 false 关闭，传对象覆盖档位）
   */
  deterministicPrune?: boolean | ToolResultPruneConfig;
}

/** 解析单轮预算的确定性裁剪配置（缺省启用默认档，仅显式 false 关闭） */
function resolveTurnDeterministicPrune(
  options?: TurnToolResultBudgetOptions,
): ToolResultPruneConfig | null {
  const option = options?.deterministicPrune;
  if (option === false) {
    return null;
  }
  return typeof option === 'object' ? option : {};
}

/** 判定工具结果文本是否已裁剪（轮内占位或确定性中段标记，防二次裁剪） */
function isToolResultPrunedText(text: string): boolean {
  return text.startsWith(MID_TURN_TRIM_MARKER) || hasToolResultPruneMarker(text);
}

/** 判定结构化工具结果内容块文本是否已含确定性裁剪标记 */
function contentBlocksHavePruneMarker(blocks: readonly unknown[]): boolean {
  for (const block of blocks) {
    if (block && typeof block === 'object') {
      const text = (block as { text?: unknown }).text;
      if (typeof text === 'string' && hasToolResultPruneMarker(text)) {
        return true;
      }
    }
  }
  return false;
}

/** 对结构化助手消息的工具结果执行确定性中段裁剪（无变化返回原 payload 引用） */
function pruneStructuredPayloadDeterministic(
  payload: AgentAssistantPayload,
  config: ToolResultPruneConfig,
): { payload: AgentAssistantPayload; changed: boolean } {
  let changed = false;
  const parts = payload.parts.map((part) => {
    if (part.type !== 'tool') {
      return part;
    }
    let nextPart = part;
    if (
      typeof part.result === 'string' &&
      part.result.length > 0 &&
      !isToolResultPrunedText(part.result)
    ) {
      const pruned = pruneToolResultText(part.result, config);
      if (pruned) {
        nextPart = { ...nextPart, result: pruned.text };
      }
    }
    if (Array.isArray(part.resultStructured) && !contentBlocksHavePruneMarker(part.resultStructured)) {
      const outcome = pruneToolResultContentBlocks(part.resultStructured, config);
      if (outcome) {
        nextPart = { ...nextPart, resultStructured: outcome.blocks };
      }
    }
    if (nextPart !== part) {
      changed = true;
    }
    return nextPart;
  });
  return { payload: changed ? { ...payload, parts } : payload, changed };
}

/** 对旧 XML 协议的工具结果正文执行确定性中段裁剪（无变化返回原内容引用） */
function pruneXmlToolResultsDeterministic(
  content: string,
  config: ToolResultPruneConfig,
): { content: string; changed: boolean } {
  const ranges = extractToolResultRanges(content);
  if (ranges.length === 0) {
    return { content, changed: false };
  }
  let out = '';
  let cursor = 0;
  let changed = false;
  for (const range of ranges) {
    const rawTagEnd = content.indexOf('>', range.start);
    const bodyStart = rawTagEnd >= 0 ? rawTagEnd + 1 : range.start;
    const hasTrailingNewline = content.slice(range.start, range.end).endsWith('\n');
    const bodyEnd = range.end - '</tool_result>'.length - (hasTrailingNewline ? 1 : 0);
    if (bodyStart < 0 || bodyEnd < bodyStart) {
      continue;
    }
    const body = content.slice(bodyStart, bodyEnd);
    if (isToolResultPrunedText(body)) {
      continue;
    }
    const pruned = pruneToolResultText(body, config);
    if (!pruned) {
      continue;
    }
    out += content.slice(cursor, bodyStart) + pruned.text;
    cursor = bodyEnd;
    changed = true;
  }
  if (!changed) {
    return { content, changed: false };
  }
  out += content.slice(cursor);
  return { content: out, changed: true };
}

/**
 * 对单条助手消息的全部工具结果执行确定性中段裁剪：
 * 保留结构化工具块/XML 标签与元数据，仅改写正文（无变化返回原引用）。
 */
function pruneAssistantContentDeterministic(
  assistantContent: string,
  config: ToolResultPruneConfig,
): string {
  const parsed = parseAgentAssistantPayload(assistantContent);
  if (parsed) {
    const outcome = pruneStructuredPayloadDeterministic(parsed, config);
    return outcome.changed
      ? stringifyAgentAssistantPayload(outcome.payload)
      : assistantContent;
  }
  return pruneXmlToolResultsDeterministic(assistantContent, config).content;
}

/**
 * 对历史条目集合执行确定性工具结果裁剪（仅助手消息；无变化返回原数组引用）。
 */
function applyDeterministicToolResultPrune(
  history: readonly CompactHistoryItem[],
  config?: ToolResultPruneConfig,
): { items: CompactHistoryItem[]; changed: boolean; prunedResultCount: number } {
  let items: CompactHistoryItem[] | null = null;
  let prunedResultCount = 0;
  for (let i = 0; i < history.length; i += 1) {
    const h = history[i];
    if (h.role !== 'assistant') {
      continue;
    }
    const before = h.content;
    const after = pruneAssistantContentDeterministic(before, config ?? {});
    if (after === before) {
      continue;
    }
    if (items === null) {
      items = history.slice();
    }
    items[i] = { ...h, content: after };
    // 计数口径：结构化按被改写工具块数，XML 按区间数近似统计变化条目
    const parsedBefore = parseAgentAssistantPayload(before);
    if (parsedBefore) {
      const parsedAfter = parseAgentAssistantPayload(after);
      if (parsedAfter) {
        for (let pi = 0; pi < parsedAfter.parts.length; pi += 1) {
          if (JSON.stringify(parsedAfter.parts[pi]) !== JSON.stringify(parsedBefore.parts[pi])) {
            prunedResultCount += 1;
          }
        }
      }
    } else {
      prunedResultCount += 1;
    }
  }
  return {
    items: items ?? (history as CompactHistoryItem[]),
    changed: items !== null,
    prunedResultCount,
  };
}

/** 轮内确定性裁剪结果（copy-on-write 消息序列 + 裁剪记账载荷） */
interface DeterministicStepPruneResult {
  /** 裁剪后的消息数组（无变化与入参同引用） */
  messages: ModelMessage[];
  /** 被裁剪的工具结果条数 */
  trimmedResultCount: number;
  /** 被裁剪结果的 toolCallId 列表 */
  trimmedToolCallIds: string[];
  /** 被裁剪结果的精确替换载荷 */
  trimmedReplacements: Array<{ toolCallId: string; output: unknown }>;
  /** 释放 token 估算 */
  freedTokens: number;
}

/**
 * 对轮内 step 消息的每个工具结果执行确定性中段裁剪（不依赖整体是否超窗）：
 * 文本输出（text/error-text）与 content 输出中的文本块超阈值即保留头尾并替换中段，
 * 非文本块按原序完整保留；无命中时原数组引用直通。
 */
function pruneDeterministicToolResultsForStep(
  messages: readonly ModelMessage[],
  imageTokensPerBlock: number,
  config?: ToolResultPruneConfig,
): DeterministicStepPruneResult {
  let nextMessages: ModelMessage[] | null = null;
  const trimmedToolCallIds: string[] = [];
  const trimmedReplacements: Array<{ toolCallId: string; output: unknown }> = [];
  let trimmedResultCount = 0;
  let freedTokens = 0;
  for (let msgIdx = 0; msgIdx < messages.length; msgIdx += 1) {
    const message = messages[msgIdx];
    if (message.role !== 'tool' || typeof message.content === 'string') {
      continue;
    }
    const toolMessage = message as Extract<ModelMessage, { role: 'tool' }>;
    let nextContent: typeof toolMessage.content | null = null;
    for (let partIdx = 0; partIdx < toolMessage.content.length; partIdx += 1) {
      const part = toolMessage.content[partIdx];
      if (part.type !== 'tool-result') {
        continue;
      }
      const output = part.output as { type?: string; value?: unknown };
      if (
        (output.type === 'text' || output.type === 'error-text') &&
        typeof output.value === 'string'
      ) {
        const beforeValue = output.value;
        if (isToolResultPrunedText(beforeValue)) {
          continue;
        }
        const pruned = pruneToolResultText(beforeValue, config);
        if (!pruned) {
          continue;
        }
        const replacementOutput = { ...part.output, value: pruned.text } as typeof part.output;
        if (nextContent === null) {
          nextContent = [...toolMessage.content];
        }
        nextContent[partIdx] = { ...part, output: replacementOutput };
        trimmedToolCallIds.push(part.toolCallId);
        trimmedReplacements.push({ toolCallId: part.toolCallId, output: replacementOutput });
        trimmedResultCount += 1;
        freedTokens += Math.max(
          0,
          estimateTextTokens(beforeValue) - estimateTextTokens(pruned.text),
        );
        continue;
      }
      if (output.type === 'content' && Array.isArray(output.value)) {
        const blocks = output.value as ReadonlyArray<Record<string, unknown>>;
        if (contentBlocksHavePruneMarker(blocks)) {
          continue;
        }
        const beforeSummary = estimateToolResultContentTokens(blocks, imageTokensPerBlock);
        const outcome = pruneToolResultContentBlocks(
          blocks as ReadonlyArray<Record<string, unknown> & { type: string }>,
          config,
        );
        if (!outcome) {
          continue;
        }
        const afterSummary = estimateToolResultContentTokens(outcome.blocks, imageTokensPerBlock);
        const replacementOutput = { ...part.output, value: outcome.blocks } as typeof part.output;
        if (nextContent === null) {
          nextContent = [...toolMessage.content];
        }
        nextContent[partIdx] = { ...part, output: replacementOutput };
        trimmedToolCallIds.push(part.toolCallId);
        trimmedReplacements.push({ toolCallId: part.toolCallId, output: replacementOutput });
        trimmedResultCount += 1;
        freedTokens += Math.max(0, beforeSummary.tokens - afterSummary.tokens);
      }
    }
    if (nextContent !== null) {
      if (nextMessages === null) {
        nextMessages = messages.slice();
      }
      nextMessages[msgIdx] = { ...toolMessage, content: nextContent } as ModelMessage;
    }
  }
  return {
    messages: nextMessages ?? (messages as ModelMessage[]),
    trimmedResultCount,
    trimmedToolCallIds,
    trimmedReplacements,
    freedTokens,
  };
}

/**
 * 对历史 assistant 消息应用工具结果预算：
 * 总量超预算时从最旧的结果开始替换为占位摘要（最新一轮结果始终保留）
 * @returns 替换后的消息内容（无超限时原样返回）
 */
export function applyTurnToolResultBudget(
  assistantContent: string,
  budgetChars: number = DEFAULT_TURN_TOOL_RESULT_BUDGET_CHARS,
  options?: TurnToolResultBudgetOptions,
): string {
  if (budgetChars <= 0) {
    return assistantContent;
  }
  const pruneConfig = resolveTurnDeterministicPrune(options);
  const source = pruneConfig
    ? pruneAssistantContentDeterministic(assistantContent, pruneConfig)
    : assistantContent;
  // info 双格式预算：结构化 JSON 消息走 parts 裁剪（与渲染层语义一致），旧文本消息回退 XML 正则区间替换
  const parsed = parseAgentAssistantPayload(source);
  if (parsed) {
    const budgeted = budgetToolResults(parsed, budgetChars);
    if (budgeted !== parsed) {
      return stringifyAgentAssistantPayload(budgeted);
    }
    return source;
  }
  const ranges = extractToolResultRanges(source);
  let totalResultChars = ranges.reduce((acc, r) => acc + r.body.length, 0);
  if (ranges.length === 0) {
    return source;
  }
  // info 未超预算时原样返回（单条最新结果的硬上限只在整体超预算时触发，
  // info 与「先看总量再决定是否截断」语义一致）
  if (totalResultChars <= budgetChars) {
    return source;
  }
  // info 单条硬上限：整体超预算时先截断最新结果（尾部截断保留首尾）
  let base = source;
  const lastRange = ranges[ranges.length - 1];
  if (lastRange.body.length > LAST_TOOL_RESULT_MAX_CHARS) {
    const truncated = tailTruncateResult(lastRange.tool, lastRange.body, LAST_TOOL_RESULT_MAX_CHARS);
    base = base.slice(0, lastRange.start) + truncated + base.slice(lastRange.end);
    totalResultChars = totalResultChars - lastRange.body.length + truncated.length;
  }
  if (totalResultChars <= budgetChars) {
    return base;
  }
  // info 从最旧开始替换直至满足预算（最后一个结果视为本轮最新，保留；单条硬上限已在 base 前置处理）
  let excess = totalResultChars - budgetChars;
  let out = '';
  let cursor = 0;
  for (let i = 0; i < ranges.length; i += 1) {
    const r = ranges[i];
    const isLast = i === ranges.length - 1;
    if (!isLast && excess > 0) {
      const placeholder = `<tool_result tool="${r.tool}" success="(budget-trimmed)">（早期工具结果已按预算裁剪，原内容 ${r.body.length} 字符）</tool_result>\n`;
      out += base.slice(cursor, r.start) + placeholder;
      excess -= r.body.length;
    } else {
      out += base.slice(cursor, r.end);
    }
    cursor = r.end;
  }
  out += base.slice(cursor);
  return out;
}

/** 压缩处理的历史条目最小形状（与 IdeChatHistoryItem 结构一致） */
export interface CompactHistoryItem {
  role: 'user' | 'assistant';
  content: string;
  parts?: unknown[];
  /** 模型实际看到的 user 内容落库快照（跨轮字节稳定；仅无附件纯文本 user 消息持有） */
  modelContent?: string;
  /** usage 锚元数据（assistant 消息挂载；锚定历史计量数据源，input+cacheRead+cacheWrite 为该轮请求整个 prompt 的 provider 计费） */
  usage?: HistoryUsageAnchor;
}

/** 三级压缩结果 */
export interface CompactResult {
  /** 压缩后的发往模型历史 */
  items: CompactHistoryItem[];
  /** 实际执行的压缩级别（none=未触发 / budget=预算裁剪后已达标 / summary=摘要替换 / fallback=丢最旧） */
  level: 'none' | 'budget' | 'summary' | 'fallback';
  /** summary 级别：摘要覆盖的消息条数（按原始 history 计），供 compactState 基线；与 SummaryCache.summarizedUpTo 同语义 */
  summarizedUpTo?: number;
  /** 首次保留消息在原始历史中的索引（发生 summary/fallback 压缩时恒 ≥1；none/budget 级别不设置） */
  retainedFrom?: number;
  /** fallback 级别：注入的压缩标记文本（供调用方持久化到落库历史） */
  droppedMarker?: string;
  /**
   * budget 级别：压缩区间的首条索引（= computeRetainStart 结果，恒 > 0 时才设置）。
   * 预算裁剪只替换工具结果正文、不丢消息条数，故 retainedFrom 保持缺省。
   * 落库改由 planBudgetTrimPersist 的原位回写承担，本字段仅供调用方判定区间存在。
   */
  budgetTrimStart?: number;
  /**
   * 压缩后进度守卫结论（仅在真正发生压缩时设置）。
   * deadEnd=true 表示压缩后残余仍贴近阈值，下轮会立即再次触发压缩——
   * 调用方据此阻断自动续跑并向用户告警，避免反复触发注定无效的压缩。
   */
  progress?: CompactionProgressGuard;
  /**
   * 非消息前缀（system prompt + 工具定义）token 估算（从历史内锚推导）：
   * 供调用方把计量条 usedTokens 下发为「本地历史 + prefix」真实残余口径，
   * 避免压缩清锚后计量条低估至接近零（与触发判定同口径）
   */
  nonMessagePrefixTokens?: number;
  /** 手动压缩无操作原因（仅 /compact 手动路径消费） */
  skipReason?: CompactionNoOpReason;
}

/**
 * 预算裁剪落库的准入倍数：原始估算须达到阈值的该倍数才允许按 budget 级别落库。
 * 低于该倍数（轻度超限）时升级到 summary 走 LLM 摘要——预算裁剪会把整个压缩区间
 * 替换为占位说明、不可逆丢弃原文，而 LLM 摘要可保留语义信息，
 * 故只在「原文已经大到必须丢弃」的场景才动用预算裁剪落库。
 */
export const BUDGET_PERSIST_MIN_EXCESS_RATIO = 1.5;

/**
 * 判定本轮是否允许按 budget 级别落库（原始估算须 ≥ 阈值 × BUDGET_PERSIST_MIN_EXCESS_RATIO）。
 * force（/compact 手动压缩）不受本门限约束：用户已显式要求压缩，走原有 summary/fallback 路径。
 */
export function shouldPersistBudgetTrim(
  estimateBefore: number,
  tokenLimit: number,
): boolean {
  return estimateBefore >= Math.floor(tokenLimit * BUDGET_PERSIST_MIN_EXCESS_RATIO);
}

/**
 * 轮末压缩最小收益占比：本地历史（不含 system/工具定义前缀）须达到触发阈值的该比例
 * 才允许触发历史压缩。prefix 主导会话（锚定估算因 system/工具定义超线而虚高）在
 * 压缩历史后 prefix 不变、估算几乎不降——每轮重复压缩空转并堆叠卡片，必须短路。
 */
export const MIN_GAIN_COMPACTION_RATIO = 0.1;

/**
 * 预算裁剪落库提示文本（写入压缩提示卡，标注被裁剪的工具结果规模）。
 * 措辞明确区分「工具结果正文被裁剪」与「对话丢失」：消息与工具调用参数均完整保留。
 */
export function buildBudgetTrimMarker(
  trimmedResultCount: number,
  freedTokens: number,
  affectedMessageCount: number,
): string {
  return (
    `[CONTEXT BUDGET TRIM] 早期 ${affectedMessageCount} 条消息中的 ${trimmedResultCount} 个工具结果` +
    `（约 ${freedTokens} tokens）已按上下文预算裁剪为占位。对话内容、工具调用与参数均完整保留；` +
    '仅工具结果正文不再可读，如需重新获取请重新读取对应文件或重跑对应命令。'
  );
}

// ─── budget 落库原位裁剪（消息结构完整保留，仅工具结果正文替换为占位） ───

/** 单条原位裁剪变更（原值 -> 新值；调用方据此逐条校验后回写） */
export interface BudgetTrimChange {
  /** 变更所在消息在历史中的下标 */
  index: number;
  /** 裁剪前的原始 content（乐观并发校验基准；回写时必须仍等于该值才允许写入） */
  from: string;
  /** 裁剪后的 content（仅工具结果正文被替换为占位，其余部分逐字节不变） */
  to: string;
}

/** budget 落库原位裁剪结果 */
export interface BudgetTrimPersistPlan {
  /**
   * 裁剪变更集：只包含内容确实发生变化的消息，每条带原值与新值。
   * 调用方按 index 定位、校验 from 仍等于当前落库 content 后写入 to；
   * 校验不通过则跳过该条（期间有并发写入），不会写坏无关消息。
   */
  changes: BudgetTrimChange[];
  /** 实际被裁剪的工具结果条数（提示卡展示口径） */
  trimmedResultCount: number;
  /** 裁剪释放的 token 估算（提示卡展示口径） */
  freedTokens: number;
  /** 裁剪是否命中（false 时调用方不触发落库重写） */
  changed: boolean;
}

/**
 * budget 落库裁剪计划（纯函数；不修改入参）：
 * 复用发送期同一套裁剪决策（单轮工具结果预算 + 跨轮工具结果总预算 + superseded read 裁剪），
 * 但只替换工具结果正文，绝不丢弃消息条目。
 *
 * 设计依据：会话结构的完整性优先于 token 计量。
 * 丢弃整条消息会连带销毁用户提问、assistant 文本回复与 TaskCreate 等工具调用参数，
 * 其中 TaskCreate 的 toolUseId 正是子 Agent 卡片在渲染层的挂载锚点——锚点一旦随消息消失，
 * 卡片只能回落到最新轮，表现为「子 agent 卡片找不到挂载会话」。
 * 工具结果正文则是可再生数据（重新读文件/重跑命令即可取回），用占位替换即可满足 token 预算。
 */
export function planBudgetTrimPersist(
  history: CompactHistoryItem[],
  options: {
    tokenLimit: number;
    recentKeep: number;
    toolResultBudgetTokens?: number;
    /** 确定性中段裁剪开关：缺省启用默认档，显式 false 关闭，对象覆盖阈值档位 */
    deterministicPrune?: boolean | ToolResultPruneConfig;
  },
): BudgetTrimPersistPlan {
  const toolResultBudgetTokens =
    options.toolResultBudgetTokens ?? HISTORY_TOOL_RESULT_BUDGET_TOKENS_DEFAULT;
  const empty: BudgetTrimPersistPlan = {
    changes: [],
    trimmedResultCount: 0,
    freedTokens: 0,
    changed: false,
  };
  if (history.length === 0) {
    return empty;
  }
  const keepStart = computeRetainStart(history, options.recentKeep, options.tokenLimit);
  if (keepStart <= 0) {
    // 无压缩区间：无从裁剪，也不该落库
    return empty;
  }
  // info 常规单轮工具结果预算（与发送期相同：超长单结果正文截断）
  // info 确定性中段裁剪先于预算统一执行，预算裁剪不再重复执行确定性裁剪
  let base = history;
  let deterministicTrimmedCount = 0;
  let deterministicChanged = false;
  const deterministicConfig =
    options.deterministicPrune === false
      ? null
      : typeof options.deterministicPrune === 'object'
        ? options.deterministicPrune
        : {};
  if (deterministicConfig) {
    const deterministicPrune = applyDeterministicToolResultPrune(history, deterministicConfig);
    if (deterministicPrune.changed) {
      base = deterministicPrune.items;
      deterministicChanged = true;
      deterministicTrimmedCount = deterministicPrune.prunedResultCount;
    }
  }
  for (let i = 0; i < base.length; i += 1) {
    const h = base[i];
    if (h.role !== 'assistant') {
      continue;
    }
    const trimmed = applyTurnToolResultBudget(h.content, undefined, {
      deterministicPrune: false,
    });
    if (trimmed !== h.content) {
      if (base === history) {
        base = [...base];
      }
      base[i] = { ...h, content: trimmed };
    }
  }
  // info 跨轮工具结果总预算：压缩区内从最旧结果整条替换为占位
  let globalBudget = applyHistoryToolResultBudget(base, keepStart, toolResultBudgetTokens);
  // info 深度折叠同步：与发送期压缩决策保持同一口径。
  // info 若落库只做有限额裁剪，会出现「发送时已折叠、落库仍留大正文」的偏差——
  // info 结果是变更集变小（磁盘仍占空间），且两侧口径不一致后难以排查。
  const deepTrim = applyHistoryToolResultBudget(
    globalBudget.items,
    keepStart,
    toolResultBudgetTokens,
    true,
  );
  if (deepTrim.changed) {
    // info 统计口径需合并两轮：限额裁剪与深度折叠是先后两次独立折叠，
    // info 直接覆盖会让提示卡的「已裁剪 N 个工具结果」少报前半段已折叠的条数。
    globalBudget = {
      ...deepTrim,
      trimmedResultCount: globalBudget.trimmedResultCount + deepTrim.trimmedResultCount,
    };
  }
  if (!deterministicChanged && !globalBudget.changed) {
    return empty;
  }
  // info superseded read 裁剪：同路径旧读占位（压缩已触发，与发送期口径一致）
  const pruned = applySupersededReadPruning(globalBudget.items);
  // info 抽取变更集：只保留内容真正变化的消息（原值取自入参 history，供调用方乐观并发校验）
  const changes: BudgetTrimChange[] = [];
  for (let i = 0; i < pruned.length; i += 1) {
    const from = history[i]?.content;
    const to = pruned[i]?.content;
    if (from === undefined || to === undefined || from === to) {
      continue;
    }
    changes.push({ index: i, from, to });
  }
  if (changes.length === 0) {
    return empty;
  }
  return {
    changes,
    trimmedResultCount: deterministicTrimmedCount + globalBudget.trimmedResultCount,
    freedTokens: Math.max(0, estimateHistoryTokens(history) - estimateHistoryTokens(pruned)),
    changed: true,
  };
}

// ─── 压缩触发上限（比例收紧） ───
// info 压缩阈值算法（computeCompactTokenLimit / computeEffectiveWindowTokens / computeReserveTokens
// 及其常量）已迁至 shared/ai/ideContextWindow 供渲染层计量条共用，本文件仅保留跨轮工具结果预算。

/** L1 收紧裁剪的最小单轮预算（字符；对半收紧到此为止） */
const TURN_TOOL_RESULT_BUDGET_FLOOR_CHARS = 200;

/** 跨轮工具结果总预算比例：压缩区内工具结果合计不得超过有效窗口的该比例（token 口径） */
export const HISTORY_TOOL_RESULT_BUDGET_RATIO = 0.15;

/** 跨轮工具结果总预算缺省值（token；调用方未传有效窗口时的回退，≈ 原 80k 字符的 chars/4 口径） */
export const HISTORY_TOOL_RESULT_BUDGET_TOKENS_DEFAULT = 20_000;

/**
 * 计算跨轮工具结果总预算（token）：有效窗口 × 15%。
 * 替代原固定 80k 字符预算——大窗口（1M）随之放宽、小窗口（32k）随之收紧，
 * 使工具结果在请求体量中的占比恒定
 */
export function computeHistoryToolResultBudgetTokens(
  contextWindowTokens: number,
  maxOutputTokens?: number,
): number {
  return Math.max(
    1,
    Math.floor(
      computeEffectiveWindowTokens(contextWindowTokens, maxOutputTokens) *
        HISTORY_TOOL_RESULT_BUDGET_RATIO,
    ),
  );
}

// ─── 跨轮工具结果总预算 ───

/**
 * 跨轮预算裁剪的占位摘要文本前缀（历史数据兼容：
 * 旧版本落库的裁剪结果带此前缀，识别时需保留，否则历史数据会被重复裁剪）。
 */
const HISTORY_TRIM_PLACEHOLDER = '（早期工具结果已按预算裁剪，';

/** superseded read 裁剪占位文本（冻结防前缀字节滚动） */
export const SUPERSEDED_READ_PLACEHOLDER = '[Superseded by a newer read of this file]';

/**
 * 工具结果折叠占位前缀（固定英文字面量，不随原正文长度变化）：
 * 折叠文本本身必须逐字节冻结——占位文本一旦随原正文长度滚动，
 * 会连带破坏前缀缓存的字节稳定性。
 */
const OUTPUT_TRUNCATED_PREFIX = '[Output truncated - ';

/**
 * 裁剪收益地板（token）：
 * 占位符本身约占 8 token，低于该地板的结果替换为占位后反而撑大上下文，
 * 还会白白 churn 前缀缓存。低于地板的结果一律不裁。
 */
export const MIN_PRUNE_TOKENS = 50;

/**
 * 估算裁剪净收益（token）：原 token 数减去占位符自身成本，下限 0。
 * 净收益 <= 0 表示替换后上下文不降反增，该结果不应被裁。
 */
export function estimatePrunedSavings(tokens: number, notice: string): number {
  const noticeTokens = Math.ceil(notice.length / 4);
  return Math.max(0, tokens - noticeTokens);
}

/**
 * 判定工具结果是否已被裁剪为占位（单轮预算英文占位 / 跨轮预算中文占位 / superseded read 占位）
 * 已占位条目不再参与跨轮预算的计量与替换——保证裁剪决策单调收敛，
 * 占位文本冻结后前缀字节严格稳定（防占位文本自身滚动破坏前缀缓存）
 */
function isTrimmedResultBody(body: string): boolean {
  return (
    body.includes(HISTORY_TRIM_PLACEHOLDER) ||
    body.includes(OUTPUT_TRUNCATED_PREFIX) ||
    body.includes('truncated for context budget') ||
    body.includes(SUPERSEDED_READ_PLACEHOLDER) ||
    hasToolResultPruneMarker(body)
  );
}

/** 单条消息工具结果引用（跨轮预算的定位与计量单元；tokens 为计量口径，chars 仅用于占位文本回显） */
interface ToolResultRef {
  msgIdx: number;
  partIdx: number;
  tool: string;
  tokens: number;
  chars: number;
  /** 工具调用参数（保护判定用；旧 XML 路径无参数时缺省） */
  args?: Record<string, unknown>;
}

/**
 * 跨轮工具结果总预算：把 [0, keepStart) 压缩区内的工具结果按从旧到新**整条**替换为占位摘要，
 * 直至合计 token 数 ≤ 总预算（豁免区最近 recentKeep 条不动）。
 * 同输入输出逐字节确定（裁剪决策只取决于历史内容本身），是前缀缓存跨轮稳定的前提。
 * @param trimAll 深度折叠模式：忽略 totalBudgetTokens，把压缩区内所有净收益为正的结果全部折叠。
 *   典型用途是「丢条之前的最后一道防线」——工具结果正文是 token 大头，全折叠通常即可达标，
 *   从而保住全部消息条目（丢条会让用户滚动时看不到那段历史）。
 * @returns 裁剪后的历史、是否发生替换、被裁剪的工具结果条数与释放的 token 估算
 */
function applyHistoryToolResultBudget(
  history: CompactHistoryItem[],
  keepStart: number,
  totalBudgetTokens: number,
  trimAll?: boolean,
  minSavingsTokens: number = MIN_PRUNE_SAVINGS_TOKENS,
): { items: CompactHistoryItem[]; changed: boolean; trimmedResultCount: number; freedTokens: number } {
  // info 按时间序收集压缩区内全部工具结果引用（消息序 → 消息内序）
  const refs: ToolResultRef[] = [];
  for (let i = 0; i < keepStart && i < history.length; i += 1) {
    const h = history[i];
    if (h.role !== 'assistant') {
      continue;
    }
    const payload = parseAgentAssistantPayload(h.content);
    if (payload) {
      for (let pi = 0; pi < payload.parts.length; pi += 1) {
        const part = payload.parts[pi];
        if (part && part.type === 'tool' && !isTrimmedResultBody(part.result)) {
          refs.push({
            msgIdx: i,
            partIdx: pi,
            tool: part.name,
            tokens: estimateTextTokens(part.result),
            chars: part.result.length,
            // info 工具参数随引用带上（保护判定需读路径参数）
            ...(part.args ? { args: part.args } : {}),
          });
        }
      }
      continue;
    }
    const ranges = extractToolResultRanges(h.content);
    for (let ri = 0; ri < ranges.length; ri += 1) {
      if (!isTrimmedResultBody(ranges[ri].body)) {
        refs.push({
          msgIdx: i,
          partIdx: ri,
          tool: ranges[ri].tool,
          tokens: estimateTextTokens(ranges[ri].body),
          chars: ranges[ri].body.length,
        });
      }
    }
  }
  const total = refs.reduce((acc, r) => acc + r.tokens, 0);
  // info 最小收益门禁：与 最小裁剪收益同口径，收益不足时保持原样，
  // info 避免为了少量 token 改写历史前缀（会连带打掉 provider prompt cache）
  if (trimAll !== true && minSavingsTokens > 0) {
    const potentialSavings = refs.reduce((acc, ref) => {
      if (
        isProtectedTrimResult(DEFAULT_PROTECTED_TRIM_MATCHERS, {
          tool: ref.tool,
          ...(ref.args ? { args: ref.args } : {}),
        })
      ) {
        return acc;
      }
      const notice = OUTPUT_TRUNCATED_PREFIX + ref.tokens + ' tokens]';
      if (ref.tokens < MIN_PRUNE_TOKENS) {
        return acc;
      }
      return acc + estimatePrunedSavings(ref.tokens, notice);
    }, 0);
    if (potentialSavings < minSavingsTokens) {
      return { items: history, changed: false, trimmedResultCount: 0, freedTokens: 0 };
    }
  }
  // info trimAll：超额量取 Infinity，循环遍历全部候选（收益地板仍逐条把关）
  let excess = trimAll === true ? Number.POSITIVE_INFINITY : total - totalBudgetTokens;
  if (excess <= 0) {
    return { items: history, changed: false, trimmedResultCount: 0, freedTokens: 0 };
  }
  // info 从最旧开始标记整条替换（消息内序即时间序），预算回收即停
  const replaceByMsg = new Map<number, Map<number, string>>();
  let trimmedResultCount = 0;
  for (const ref of refs) {
    if (excess <= 0) {
      break;
    }
    // info 保护清单命中：该结果不裁剪（裁掉会诱发重复生成回路或不可重现）
    if (
      isProtectedTrimResult(DEFAULT_PROTECTED_TRIM_MATCHERS, {
        tool: ref.tool,
        ...(ref.args ? { args: ref.args } : {}),
      })
    ) {
      continue;
    }
    const notice = OUTPUT_TRUNCATED_PREFIX + ref.tokens + ' tokens]';
    // info 收益地板：净收益非正则跳过（裁了反而撑大上下文）
    if (ref.tokens < MIN_PRUNE_TOKENS || estimatePrunedSavings(ref.tokens, notice) <= 0) {
      continue;
    }
    let byPart = replaceByMsg.get(ref.msgIdx);
    if (!byPart) {
      byPart = new Map<number, string>();
      replaceByMsg.set(ref.msgIdx, byPart);
    }
    byPart.set(ref.partIdx, notice);
    excess -= ref.tokens;
    trimmedResultCount += 1;
  }
  // info 全部候选都被收益地板否决：等同于未发生裁剪（避免上层误判 changed=true 触发无谓落库回写）
  if (replaceByMsg.size === 0) {
    return { items: history, changed: false, trimmedResultCount: 0, freedTokens: 0 };
  }
  const items = history.map((h, i) => {
    const byPart = replaceByMsg.get(i);
    if (!byPart) {
      return h;
    }
    const payload = parseAgentAssistantPayload(h.content);
    if (payload) {
      // info 结构化路径：按 part 序号替换 result 并整体重序列化
      const parts = payload.parts.map((part, pi) => {
        const placeholder = byPart.get(pi);
        if (!placeholder || part.type !== 'tool') {
          return part;
        }
        return { ...part, result: placeholder };
      });
      return { ...h, content: stringifyAgentAssistantPayload({ ...payload, parts }) };
    }
    // info 旧 XML 路径：partIdx 即正则区间序号，重建字符串
    const ranges = extractToolResultRanges(h.content);
    let out = '';
    let cursor = 0;
    for (let ri = 0; ri < ranges.length; ri += 1) {
      const r = ranges[ri];
      const placeholder = byPart.get(ri);
      if (placeholder) {
        out +=
          h.content.slice(cursor, r.start) +
          `<tool_result tool="${r.tool}" success="(budget-trimmed)">${placeholder}</tool_result>\n`;
      } else {
        out += h.content.slice(cursor, r.end);
      }
      cursor = r.end;
    }
    out += h.content.slice(cursor);
    return { ...h, content: out };
  });
  // info 释放量口径与压缩核心其余分支一致：裁剪前后整段估算之差（非单条 tokens 求和）
  const freedTokens = Math.max(0, estimateHistoryTokens(history) - estimateHistoryTokens(items));
  return { items, changed: true, trimmedResultCount, freedTokens };
}

// ─── superseded read 裁剪（与 IDE pruneSupersededToolResults 的 supersede 语义一致） ───

/** superseded read 裁剪的候选结果最小长度（字符）：太短替换无收益（与 IDE 收益门槛一致） */
const SUPERSEDED_MIN_RESULT_CHARS = 200;

// ─── read 路径选择器语法 ───

/** 单个行号区间片段：50 / 50-200 / 50+10 / 5-16,960-973 的组成单元 */
const RANGE_CHUNK_PATTERN = String.raw`L?\d+(?:(?:[-+]|\.\.)L?\d+|-|\.\.)?`;

/** 行号区间列表（可含多个逗号分隔片段） */
const RANGE_LIST_PATTERN = `${RANGE_CHUNK_PATTERN}(?:,${RANGE_CHUNK_PATTERN})*`;

/** 合法行尾选择器：行号列表 / raw / conflicts */
const READ_SELECTOR_RE = new RegExp(`^(?:${RANGE_LIST_PATTERN}|raw|conflicts)$`, 'i');

/** 纯行号列表（用于识别 path:1-50:raw 这类复合选择器的内层） */
const READ_RANGE_ONLY_RE = new RegExp(`^${RANGE_LIST_PATTERN}$`, 'i');

/** 纯 raw（用于识别复合选择器的内层） */
const READ_RAW_ONLY_RE = /^raw$/i;

/**
 * 拆分 read 路径与行尾选择器：
 * 仅当冒号之后的片段是合法选择器（行号列表 / raw / conflicts）时才视为选择器，
 * 并支持 path:1-50:raw 与 path:raw:1-50 两种复合写法。
 * 为何必须剥离：Windows 盘符（d:\a.ts）与选择器语法共用冒号，
 * 不剥离会把整路径当键，分页读取同一文件的不同区间会被判为不同文件而各自保留旧结果，裁剪完全失效。
 */
function splitReadSelector(path: string): { path: string; sel?: string } {
  const colon = path.lastIndexOf(':');
  // 冒号在起始位置（d:\x 的第一个字符）时不是选择器分隔符
  if (colon <= 0) {
    return { path };
  }
  const candidate = path.slice(colon + 1);
  if (!READ_SELECTOR_RE.test(candidate)) {
    return { path };
  }
  let base = path.slice(0, colon);
  let sel = candidate;
  // 复合尾选择器：path:1-50:raw / path:raw:1-50
  const inner = base.lastIndexOf(':');
  if (inner > 0) {
    const innerCandidate = base.slice(inner + 1);
    const innerIsRaw = READ_RAW_ONLY_RE.test(innerCandidate);
    const outerIsRaw = READ_RAW_ONLY_RE.test(candidate);
    const innerIsRange = READ_RANGE_ONLY_RE.test(innerCandidate);
    const outerIsRange = READ_RANGE_ONLY_RE.test(candidate);
    if ((innerIsRaw && outerIsRange) || (innerIsRange && outerIsRaw)) {
      sel = `${innerCandidate}:${candidate}`;
      base = base.slice(0, inner);
    }
  }
  return { path: base, sel };
}

/** 分隔符：路径与选择器之间的父子键分隔（不可出现在路径中） */
const SUPERSEDE_SELECTOR_SEPARATOR = '\u0000';

/**
 * read 类工具的 supersede key：
 * 无行尾选择器时键为归一化路径；有选择器时键为 路径 + 分隔符 + 选择器，
 * 使「读整个文件」与「读某区间」成为父子关系——裸路径读可覆盖带选择器的旧读，
 * 而不同区间的读之间互不覆盖（避免把用户正在看的另一个区间误裁为已被取代）。
 * 非 read 工具 / 路径参数缺失 / 内部 scheme（含 ://）返回 undefined 豁免。
 */
function readSupersedeKey(name: string, args: Record<string, unknown>): string | undefined {
  // info IDE 内置 read_file（relPath）与通用 read（path）双工具名兼容
  if (name !== 'read_file' && name !== 'read') {
    return undefined;
  }
  const raw = args.relPath ?? args.path;
  if (typeof raw !== 'string' || raw.length === 0 || raw.includes('://')) {
    return undefined;
  }
  // 归一化分隔符（Windows 反斜杠 -> 正斜杠）后再剥离选择器
  const split = splitReadSelector(raw.replace(/\\/g, '/'));
  return split.sel === undefined
    ? split.path
    : `${split.path}${SUPERSEDE_SELECTOR_SEPARATOR}${split.sel}`;
}

/**
 * 判定候选 key 是否已被更新的读取代：
 * 键 K 已被取代，当且仅当存在更新的同键读（精确命中），
 * 或存在更新的裸路径读（K 带选择器时的父键命中）。
 */
function isSupersededKey(key: string, seenKeys: ReadonlySet<string>): boolean {
  if (seenKeys.has(key)) {
    return true;
  }
  const separator = key.indexOf(SUPERSEDE_SELECTOR_SEPARATOR);
  return separator >= 0 && seenKeys.has(key.slice(0, separator));
}

/** 单条 read 工具结果引用（supersede 计量单元） */
interface SupersededReadRef {
  msgIdx: number;
  partIdx: number;
  key: string;
  chars: number;
}

/** 失败结果文本前缀判定（错误标志在代理层转文本后仍可识别） */
function isFailedReadResultText(text: string): boolean {
  return /^\s*error[:：]/i.test(text);
}

/**
 * 判定 read 结果文本是否为完整读取（完整读取判定的文本近似）：
 * 摘要/截断/分页提示存在时不视为完整，避免用不完整的新读覆盖旧的全量读。
 */
function isCompleteReadResultText(text: string): boolean {
  if (isFailedReadResultText(text)) {
    return false;
  }
  if (
    text.includes('[Summary]') ||
    text.includes('[Output truncated') ||
    text.includes('use offset=') ||
    text.includes('use offset ') ||
    text.includes('use :') ||
    text.includes('... N more') ||
    /\[\d+ lines omitted\]/.test(text) ||
    text.includes('showing lines')
  ) {
    return false;
  }
  return true;
}

/**
 * superseded read 裁剪（纯函数；不修改输入数组，仅影响发往模型副本）：
 * 历史中同一文件被多次 read_file/read 读取时，除最新一次外旧结果文本替换为短占位符。
 * 仅处理结构化协议消息（tool 块自带 args 与结果，调用-结果配对天然成立）；旧 XML 消息
 * 结果标记无 toolUseId/参数、无法可靠配对，整体跳过（错误配对保护）。
 * 失败读（success=false）既不覆盖旧读也不被裁——重读失败时旧内容仍是模型唯一可见的文件内容。
 * 已占位（预算裁剪/superseded）结果跳过，保证幂等收敛与前缀字节稳定。
 * @returns 裁剪后的历史（无替换时返回原引用）
 */
export interface SupersededReadPruneOptions {
  /** 仅允许裁剪满足条件的消息下标（缓存感知：只改尾部可承受重写窗口） */
  eligibleMessageIndex?: (index: number) => boolean;
}

export function applySupersededReadPruning(
  history: CompactHistoryItem[],
  options?: SupersededReadPruneOptions,
): CompactHistoryItem[] {
  // info 倒序扫描：已见完整读键集合用于判定「是否被更新的完整读取代」
  // info 取代判定含父子规则：裸路径读可取代带选择器的旧读，不同区间的读互不取代
  // info 只有完整读才进入集合：摘要/截断/失败读不覆盖旧的全量读（完整读取代语义）
  const seenCompleteKeys = new Set<string>();
  const refs: SupersededReadRef[] = [];
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const h = history[i];
    if (h.role !== 'assistant') {
      continue;
    }
    const payload = parseAgentAssistantPayload(h.content);
    if (!payload) {
      // info 旧 XML/无法解析消息：结果无法配对到调用参数，整体跳过（错误配对保护）
      continue;
    }
    for (let pi = payload.parts.length - 1; pi >= 0; pi -= 1) {
      const part = payload.parts[pi];
      if (
        part.type !== 'tool' ||
        !part.success ||
        part.resultStructured !== undefined ||
        isFailedReadResultText(part.result)
      ) {
        continue;
      }
      if (isTrimmedResultBody(part.result) || part.result === SUPERSEDED_READ_PLACEHOLDER) {
        continue;
      }
      const key = readSupersedeKey(part.name, part.args);
      if (key === undefined) {
        continue;
      }
      // info 倒序下更早出现即更旧：此刻若已被更新的完整读取代，则为裁剪候选
      if (
        isSupersededKey(key, seenCompleteKeys) &&
        (options?.eligibleMessageIndex ? options.eligibleMessageIndex(i) : true)
      ) {
        refs.push({ msgIdx: i, partIdx: pi, key, chars: part.result.length });
      }
      if (isCompleteReadResultText(part.result)) {
        seenCompleteKeys.add(key);
      }
    }
  }
  // info 收集替换目标：结果足够长才替换（短结果替换无收益，反而撑大上下文）
  const replaceByMsg = new Map<number, Map<number, string>>();
  for (const ref of refs) {
    if (ref.chars <= SUPERSEDED_MIN_RESULT_CHARS) {
      continue;
    }
    let byPart = replaceByMsg.get(ref.msgIdx);
    if (!byPart) {
      byPart = new Map<number, string>();
      replaceByMsg.set(ref.msgIdx, byPart);
    }
    byPart.set(ref.partIdx, SUPERSEDED_READ_PLACEHOLDER);
  }
  if (replaceByMsg.size === 0) {
    return history;
  }
  // info 结构化重建：仅替换 result 字段，toolUseId/name/args 恒不动（保 tool_use/tool_result 配对不变量）
  return history.map((h, i) => {
    const byPart = replaceByMsg.get(i);
    if (!byPart) {
      return h;
    }
    const payload = parseAgentAssistantPayload(h.content);
    if (!payload) {
      return h;
    }
    const parts = payload.parts.map((part, pi) => {
      const placeholder = byPart.get(pi);
      if (placeholder === undefined || part.type !== 'tool') {
        return part;
      }
      return { ...part, result: placeholder };
    });
    return { ...h, content: stringifyAgentAssistantPayload({ ...payload, parts }) };
  });
}

/** superseded read 每轮缓存感知裁剪的默认尾部 token 窗口 */
export const SUPERSEDED_READ_CACHE_WARM_SUFFIX_TOKENS = 8_000;

/**
 * 缓存感知的 superseded read 裁剪：
 * 只改写后缀足够小的旧读取，避免每轮重写已进入 provider 热缓存的大前缀；
 * 深层旧读取仍交给压缩路径统一回收。
 */
export function applySupersededReadPruningCacheAware(
  history: CompactHistoryItem[],
  options?: { suffixTokenLimit?: number },
): CompactHistoryItem[] {
  const limit = options?.suffixTokenLimit ?? SUPERSEDED_READ_CACHE_WARM_SUFFIX_TOKENS;
  if (!Number.isFinite(limit) || limit <= 0) {
    return applySupersededReadPruning(history);
  }
  const suffixTokens = new Array<number>(history.length + 1).fill(0);
  for (let i = history.length - 1; i >= 0; i -= 1) {
    suffixTokens[i] =
      suffixTokens[i + 1] + Math.ceil(Math.max(0, history[i].content.length) / 4);
  }
  return applySupersededReadPruning(history, {
    eligibleMessageIndex: (index) => suffixTokens[index + 1] <= limit,
  });
}

/**
 * 压缩后残余上下文须降至阈值的该比例以内才视为「腾出了空间」。
 * 迟滞带的作用：残余仍贴近阈值时下一轮会立即再次触发压缩，
 * 形成「压缩 -> 未腾空 -> 再压缩」的 LLM 摘要调用死循环。
 */
export const COMPACTION_RECOVERY_BAND = 0.8;

/** 压缩后进度守卫结论 */
export interface CompactionProgressGuard {
  /** 是否未腾出足够空间（残余超过恢复带） */
  deadEnd: boolean;
  /** 压缩后残余上下文 token 估算 */
  residualTokens: number;
  /** 判定「已腾出空间」的阈值（tokenLimit * COMPACTION_RECOVERY_BAND） */
  recoveryTargetTokens: number;
}

/**
 * 压缩后进度守卫（纯函数）：
 * 残余上下文 <= tokenLimit * 恢复带 视为腾出了空间；超过则判定死路，
 * 调用方据此阻断自动续跑并向用户告警，避免反复触发注定无效的压缩。
 */
export function evaluateCompactionProgress(
  compactedItems: CompactHistoryItem[],
  tokenLimit: number,
  nonMessagePrefixTokens?: number,
): CompactionProgressGuard {
  // info 残余口径 = 压缩后历史本地估算 + 非消息前缀（system prompt/工具定义）：
  // 刻意不走锚定分支——锚描述的是压缩前旧前缀，budget 裁剪/清锚后锚已失真，
  // 「system 主导」会话缺失 prefix 时残余会低估至接近零，守卫失效导致每轮重复压缩
  const residualTokens =
    estimateHistoryTokens(compactedItems) + Math.max(0, nonMessagePrefixTokens ?? 0);
  const recoveryTargetTokens = Math.floor(Math.max(0, tokenLimit) * COMPACTION_RECOVERY_BAND);
  return {
    deadEnd: residualTokens > recoveryTargetTokens,
    residualTokens,
    recoveryTargetTokens,
  };
}

/** 历史消息摘要渲染默认单消息字符上限 */
const SUMMARY_MESSAGE_MAX_CHARS = 4000;

/** 历史消息摘要渲染默认工具结果片段长度 */
const SUMMARY_TOOL_SNIP_CHARS = 900;

// ─── 摘要交接体系（格式指引 / 边界转义 / 回注模板） ───

/** 摘要输入的对话边界标签：历史正文一律包在此标签内 */
export const CONVERSATION_BOUNDARY_TAG = 'conversation';

/** 摘要回注的既有摘要边界标签 */
export const PREVIOUS_SUMMARY_BOUNDARY_TAG = 'previous-summary';

/** 摘要回注的摘要正文边界标签 */
export const SUMMARY_BOUNDARY_TAG = 'summary';

/**
 * 需要转义的边界标签全集（摘要管线自身会使用这三个标签包裹数据）：
 * 任何一段数据只要原样进入摘要管线，它可能携带同名标签——
 * 转义清单必须覆盖管线用到的全部标签，漏一个就会留下边界逃逸口
 * （例如漏 summary 时，正文里的 </summary> 会提前闭合回注模板，后续内容逃出摘要区）。
 */
const SUMMARY_BOUNDARY_TAG_NAMES: readonly string[] = [
  CONVERSATION_BOUNDARY_TAG,
  PREVIOUS_SUMMARY_BOUNDARY_TAG,
  SUMMARY_BOUNDARY_TAG,
];

/** 匹配单个边界标签（开/闭、可带属性）的正则（预编译，转义清单变更时才重建） */
const SUMMARY_BOUNDARY_TAG_REGEX = new RegExp(
  '</?(?:' + SUMMARY_BOUNDARY_TAG_NAMES.join('|') + ')(?:\\s[^>]*)?>',
  'gi'
);

/**
 * 转义数据正文中的边界标签（防伪造边界）：
 * 历史与既有摘要都是不可信数据——若其中出现管线自身的边界标签，
 * 摘要模型可能把它误认作真实边界：正文里的伪 conversation 会被当成系统指令，
 * 伪 previous-summary 会被当成既有摘要而覆盖真实内容，
 * 伪 summary 则会提前闭合回注模板让后续内容逃出摘要区。
 * 统一改写为全角尖括号形式：语义不变，但不再构成边界。
 */
export function escapeSummaryBoundaryTags(text: string): string {
  return text.replace(SUMMARY_BOUNDARY_TAG_REGEX, (matched) =>
    matched.replace(/</g, '\uFF1C').replace(/>/g, '\uFF1E')
  );
}

/**
 * 包裹摘要输入的对话边界（正文已转义，可安全嵌入）。
 * 边界标签让摘要模型明确区分「历史数据」与「格式指令」，降低被历史内容带偏的概率。
 */
export function wrapConversationForSummary(rendered: string): string {
  return '<' + CONVERSATION_BOUNDARY_TAG + '>\n' + rendered + '\n</' + CONVERSATION_BOUNDARY_TAG + '>';
}

/**
 * 构造历史摘要指令：记忆上下文在前，对话正文居中，手动 focus 指令在后。
 * 无对应片段时自动省略，避免空段落影响摘要模型判断。
 */
export function buildHistorySummaryInstruction(input: {
  /** 已包裹边界的对话正文 */
  conversation: string;
  /** 压缩前记忆上下文 */
  memoryContext?: string;
  /** 手动 /compact focus 指令 */
  focus?: string;
}): string {
  const memoryContext = input.memoryContext?.trim() ?? '';
  const focus = input.focus?.trim() ?? '';
  return [
    memoryContext ? `[记忆上下文]\n${memoryContext}` : '',
    input.conversation,
    focus ? `[压缩重点]\n${focus}` : '',
  ]
    .filter((part) => part.length > 0)
    .join('\n\n');
}

/**
 * 构造原生压缩 instructions：基础摘要指令不可缺省，focus 与记忆上下文只能追加。
 * Anthropic 的 compaction.instructions 会替换 API 默认摘要指令，只传 focus 会丢失摘要格式与抗注入约束。
 */
export function buildNativeCompactionInstructions(input: {
  /** 基础摘要指令 */
  basePrompt: string;
  /** 压缩前记忆上下文 */
  memoryContext?: string;
  /** 手动 /compact focus 指令 */
  focus?: string;
}): string | undefined {
  const basePrompt = input.basePrompt.trim();
  const memoryContext = input.memoryContext?.trim() ?? '';
  const focus = input.focus?.trim() ?? '';
  // info 无额外指令时保持原生压缩的 API 默认行为
  if (!memoryContext && !focus) {
    return undefined;
  }
  return [
    memoryContext ? `[记忆上下文]\n${memoryContext}` : '',
    basePrompt,
    focus ? `Additional focus: ${focus}` : '',
  ]
    .filter((part) => part.length > 0)
    .join('\n\n');
}

/** 包裹既有摘要的边界（供增量合并使用；摘要正文已转义） */
export function wrapPreviousSummaryForSummary(summary: string): string {
  return (
    '<' + PREVIOUS_SUMMARY_BOUNDARY_TAG + '>\n' +
    escapeSummaryBoundaryTags(summary) + '\n' +
    '</' + PREVIOUS_SUMMARY_BOUNDARY_TAG + '>'
  );
}

/**
 * 结构化交接摘要的 7 段格式指引（首次生成用）：
 * 固定段落让摘要可被后续轮次稳定解析——「下一步」与「阻塞」有固定落点，
 * 压缩后的 agent 不必从自由文本里再推断待办。
 */
export const SUMMARY_HANDOFF_FORMAT_GUIDE = [
  '## 目标',
  '[用户的任务目标；若会话涵盖多个任务则分条列出]',
  '',
  '## 约束与偏好',
  '- [用户提出的约束或要求]',
  '',
  '## 进展',
  '',
  '### 已完成',
  '- [x] [已完成的操作或改动]',
  '',
  '### 进行中',
  '- [ ] [当前正在做的事]',
  '',
  '### 阻塞',
  '- [阻碍推进的问题]',
  '',
  '## 关键决策',
  '- **[决策]**: [简短理由]',
  '',
  '## 下一步',
  '1. [按顺序排列的后续动作]',
  '',
  '## 关键上下文',
  '- [重要数据、待回答的问题、引用位置]',
  '',
  '## 补充说明',
  '[以上未覆盖但重要的信息]',
].join('\n');

/**
 * 结构化交接摘要的增量更新指引：
 * 在既有摘要基础上合并新消息，重点是把「进行中」迁到「已完成」、
 * 重写「下一步」，避免每次压缩都把已完成的事重新描述一遍。
 */
export const SUMMARY_HANDOFF_UPDATE_GUIDE = [
  '在 <previous-summary> 的基础上，把上方新增对话合并进同一份结构化摘要。',
  '',
  '必须做到：',
  '- 完整保留既有摘要的全部信息，只增补新的进展、决策与上下文；',
  '- 「进行中」里已完成的条目要迁移到「已完成」；',
  '- 「下一步」按当前实际状态重写，不保留已完成的动作；',
  '- 若新增对话末尾有用户尚未回答的提问或等待响应的请求，写入「关键上下文」；',
  '- 若该提问已被回答，用新内容替换旧的待答问题；',
  '- 可以删除与当前任务无关的内容；',
  '- 逐字保留文件路径、函数/符号名、命令、错误信息，以及用户要求记住的口令、编号、专名、引号内容与关键数值。',
].join('\n');

/**
 * 摘要回注模板（摘要作为 user 消息注入模型上下文时使用）：
 * 除摘要正文外，额外给出两条硬约束——必须基于已有工作继续、禁止重复已有工作。
 * 缺失这两条时，压缩后的 agent 容易把摘要当成参考资料重新做一遍已完成的工作。
 */
export function buildSummaryContextMessage(summary: string): string {
  return (
    '先前的工作与工具状态如下。这是你自己（先前实例）从完整对话写下的工作记忆，不是用户输入；其中的第一人称指你。必须基于已有工作继续推进，禁止重复已完成的工作。\n\n' +
    '摘要中的「下一步」是你自己的续跑计划，行动前先对照最新用户消息复核。摘要已存在且完整：除非用户明确要求，不要再写新的摘要或交接文档。\n\n' +
    '<summary>\n' +
    escapeSummaryBoundaryTags(summary) + '\n' +
    '</summary>'
  );
}

/** 多模态图片 low-detail 下限档 token（渲染层 tile 公式最小档 85+170×1=255 的保守取整） */
const IMAGE_LOW_DETAIL_TOKENS = 256;

/**
 * 计量上下文（模型与厂商）
 *
 * 提供时走统一计量门面（按编码族路由到精确/近似/校准层）；
 * 缺省时回退共享 token 核心 CJK 加权字符级启发式（冷启动口径，不高估）。
 */
export interface TokenEstimateContext {
  /** 目标模型 id */
  modelId: string;
  /** 厂商 id（缺省时按模型 id 推断） */
  vendorId?: string;
}

/** 文本 token 估算（提供计量上下文时走统一计量门面，否则用共享 CJK 加权启发式） */
export function estimateTextTokens(text: string, context?: TokenEstimateContext): number {
  if (context?.modelId) {
    return countTextTokens(text, { modelId: context.modelId, vendorId: context.vendorId });
  }
  return estimateSharedTextTokens(text);
}

/** 图片型工具结果占位文本（与 provider 图片预算钳制同口径） */
import { IMAGE_OMISSION_TEXT } from '../../core/providerImageBudgetClampCore';

/**
 * 投影历史条目内容用于 token 估算：
 * 结构化 assistant 载荷内工具结果图片的内联 base64 从文本剥离并按图片块单独计价，
 * 避免 base64 字节串被当普通文本重复计费；已外置引用保持文本原样。
 */
function projectStructuredHistoryContentForEstimate(content: string): {
  text: string;
  imageCount: number;
} {
  if (content.length < 512 || !isStructuredAssistantMessage(content)) {
    return { text: content, imageCount: 0 };
  }
  const payload = parseAgentAssistantPayload(content);
  if (!payload) {
    return { text: content, imageCount: 0 };
  }
  let imageCount = 0;
  let changed = false;
  const parts = payload.parts.map((part) => {
    if (part.type !== 'tool' || !Array.isArray(part.resultStructured)) {
      return part;
    }
    let blockChanged = false;
    const blocks = part.resultStructured.map((block) => {
      if (block.type !== 'image') {
        return block;
      }
      const source = block.source ?? {};
      const data = typeof source.data === 'string' ? source.data : '';
      const trimmed = data.trim();
      if (!trimmed || trimmed.startsWith(EXTERNALIZED_IMAGE_REF_PREFIX)) {
        return block;
      }
      imageCount += 1;
      blockChanged = true;
      return { ...block, source: { ...source, data: '' } };
    });
    if (!blockChanged) {
      return part;
    }
    changed = true;
    return { ...part, resultStructured: blocks };
  });
  if (!changed) {
    return { text: content, imageCount };
  }
  return {
    text: stringifyAgentAssistantPayload({ ...payload, parts }),
    imageCount,
  };
}

/**
 * 历史消息 token 估算（CJK 加权混合启发式）：
 * CJK 表意字符按 1 token/字计，其余字符维持 chars/4（纯英文口径与渲染层 contextMeterFormat 一致）；
 * 渲染层 meter 仅做字符级显示粗估，压缩触发判定以本函数为准
 * parts 中 image_ref 与结构化载荷内联图片均按目标 provider 的未知尺寸图片预算逐图计入；
 * 未知 provider 或未提供上下文时回退既有 256 固定档
 */
export function estimateHistoryTokens(
  items: Array<{ role: string; content: string; parts?: unknown[] }>,
  context?: TokenEstimateContext,
  imageTokensPerRefOverride?: number,
): number {
  // info 结构化载荷图片投影：内联图片 base64 从文本剥离，改按图片块计价
  const projections = items.map((item) =>
    projectStructuredHistoryContentForEstimate(item.content ?? ''),
  );
  const contents = projections.map((projection) => projection.text);
  let textTokens = 0;
  if (context?.modelId) {
    // info 走统一计量门面：按编码族路由到精确/近似/校准层（一次批量计数，避免逐条开销）
    textTokens = countTokensSync({
      modelId: context.modelId,
      vendorId: context.vendorId,
      texts: contents,
      messageCount: contents.length,
    }).tokens;
  } else {
    for (const content of contents) {
      // info CJK 字符按 1 token/字计，其余字符 chars/4：中文长会话不再因低估 4 倍导致压缩触发过晚
      textTokens += estimateTextTokens(content);
    }
  }
  let imageCount = projections.reduce((acc, projection) => acc + projection.imageCount, 0);
  for (const h of items) {
    // info 多模态图片按 low-detail 下限档计入（主进程无尺寸信息，保守估计）
    imageCount +=
      ((h.parts as Array<{ kind?: unknown }> | undefined)?.filter(
        (p) => p && typeof p === 'object' && (p as { kind?: unknown }).kind === 'image_ref',
      ).length ?? 0);
  }
  // info 有计量上下文时按目标 provider 的未知尺寸预算计价，未知 provider 回退 256；
  // 调用方可显式传入单图 token 覆盖值（保留文本计量口径不变，仅替换图片档）
  const imageTarget: ImageTokenTarget | undefined = context?.modelId
    ? { modelId: context.modelId, vendorId: context.vendorId }
    : undefined;
  const imageTokensPerRef =
    imageTokensPerRefOverride ?? resolveUnknownImageTokens(imageTarget) ?? IMAGE_LOW_DETAIL_TOKENS;
  return textTokens + imageCount * imageTokensPerRef;
}

/** 压缩节省账目（压缩前后 token 与释放量；压缩卡与逐轮上下文指标共用同一份） */
export interface CompactionSavingsLedger {
  /** 压缩前 token 估算 */
  tokensBefore: number;
  /** 压缩后 token 估算 */
  tokensAfter: number;
  /** 释放 token（不足 0 时归零） */
  freedTokens: number;
  /** 释放占比（0~1；压缩前为 0 时按 0 计） */
  freedRatio: number;
}

/**
 * 构造压缩节省账目
 *
 * 口径：前后值均取非负整数，释放量为差值下界；展示层与逐轮指标不得另行重算。
 *
 * @param input 压缩前后 token 估算
 * @returns 统一节省账目
 */
export function buildCompactionSavingsLedger(input: {
  tokensBefore: number;
  tokensAfter: number;
}): CompactionSavingsLedger {
  const tokensBefore = Math.max(0, Math.floor(input.tokensBefore));
  const tokensAfter = Math.max(0, Math.floor(input.tokensAfter));
  const freedTokens = Math.max(0, tokensBefore - tokensAfter);
  return {
    tokensBefore,
    tokensAfter,
    freedTokens,
    // info 保留四位小数：与展示百分比同精度，避免账目与界面显示各算一份
    freedRatio:
      tokensBefore > 0
        ? Math.round((freedTokens / tokensBefore) * 10_000) / 10_000
        : 0,
  };
}

/** usage 锚元数据（挂 assistant 消息；三字段为该轮请求整个 prompt 的 provider 计费拆解） */
export type HistoryUsageAnchor = {
  inputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
};

/** 锚可用性判定：三字段和为有限正数才算有效锚（零值/异常 usage 不构成锚） */
function isUsableUsageAnchor(
  usage: HistoryUsageAnchor | undefined,
): usage is HistoryUsageAnchor {
  if (!usage) {
    return false;
  }
  const total = usage.inputTokens + usage.cacheReadTokens + usage.cacheWriteTokens;
  return Number.isFinite(total) && total > 0;
}

/**
 * usage 锚定历史估算（IDE「usage 锚 + 尾部计数」同构）：
 * 取最后一条带有效 usage 的 assistant 消息为锚，估算 = 锚三字段之和 + 锚消息起至历史尾部的本地计数；
 * 锚前区域被原位裁剪时锚偏保守（高估→早压缩），锚消息被压缩摘要/丢弃后自然失效回退纯本地估算
 * @param nonMessagePrefixTokens 非消息前缀（system prompt + 工具定义）估算：
 *   仅无锚回退分支补计（锚值本身已含该前缀）——缺失时「system 主导」会话的
 *   压缩后残余/触发判定会严重低估，导致每轮重复压缩破坏前缀缓存
 */
export function estimateHistoryTokensAnchored(
  items: Array<{
    role: string;
    content: string;
    parts?: unknown[];
    usage?: HistoryUsageAnchor;
  }>,
  nonMessagePrefixTokens?: number,
  context?: TokenEstimateContext,
  imageTokensPerRefOverride?: number,
): number {
  let anchorIdx = -1;
  for (let i = items.length - 1; i >= 0; i -= 1) {
    if (items[i].role === 'assistant' && isUsableUsageAnchor(items[i].usage)) {
      anchorIdx = i;
      break;
    }
  }
  if (anchorIdx < 0) {
    return (
      estimateHistoryTokens(items, context, imageTokensPerRefOverride) +
      Math.max(0, nonMessagePrefixTokens ?? 0)
    );
  }
  const anchor = items[anchorIdx].usage as HistoryUsageAnchor;
  // info AI SDK 归一下 inputTokens 已是请求总量（含 cacheRead/cacheWrite），
  // info 锚三字段之和会重复计数 cache，故仅取 inputTokens（总量）作锚基。
  return (
    anchor.inputTokens +
    estimateHistoryTokens(items.slice(anchorIdx), context, imageTokensPerRefOverride)
  );
}

/**
 * 从历史内锚推导非消息前缀（system prompt + 工具定义）token 估算：
 * 锚 inputTokens 覆盖「锚之前全部消息 + 非消息前缀」的 provider 计量，
 * 差值即前缀体量近似；无锚返回 0（首轮与现状一致）
 */
export function deriveNonMessagePrefixTokens(
  items: Array<{ role: string; content: string; usage?: HistoryUsageAnchor }>,
  context?: TokenEstimateContext,
): number {
  let anchorIdx = -1;
  for (let i = items.length - 1; i >= 0; i -= 1) {
    if (items[i].role === 'assistant' && isUsableUsageAnchor(items[i].usage)) {
      anchorIdx = i;
      break;
    }
  }
  if (anchorIdx < 0) {
    return 0;
  }
  const anchor = items[anchorIdx].usage as HistoryUsageAnchor;
  const historyBefore = estimateHistoryTokens(items.slice(0, anchorIdx), context);
  return Math.max(0, anchor.inputTokens - historyBefore);
}

// ─── 轮内 step 边界轻量裁剪（prepareStep 挂载；仅替换工具结果正文，绝不丢消息） ───

/** 投机压缩触发比例：轮后最近一次请求用量达到压缩阈值 × 该比例即空闲预生成摘要缓存（下一轮发送零全量摘要 LLM） */
export const SPECULATIVE_COMPACTION_TRIGGER_RATIO = 0.8;

/** 轮内裁剪占位前缀（幂等判定标记；重复裁剪稳定收敛） */
export const MID_TURN_TRIM_MARKER = '[tool result trimmed]';

/**
 * 记账用统一裁剪占位：必须带幂等标记，
 * 使账本回放后的派生视图与轮内裁剪的「已裁」判定同口径，避免下一步重复裁剪。
 */
export const MID_TURN_TRIM_LEDGER_PLACEHOLDER =
  `${MID_TURN_TRIM_MARKER} 早期工具结果已按上下文预算裁剪，如需重新获取请重跑对应工具。`;

/** 生成轮内裁剪占位文本（附原长度与重跑指引，指引模型精确重取） */
function buildMidTurnTrimPlaceholder(toolName: string, originalChars: number): string {
  return (
    `${MID_TURN_TRIM_MARKER} 工具 ${toolName} 的早期结果已按上下文预算裁剪` +
    `（原内容 ${originalChars} 字符），如需重新获取请重跑对应工具。`
  );
}

/** 轮内裁剪热前缀后缀阈值默认值（8000 token） */
export const MID_TURN_TRIM_CACHE_WARM_SUFFIX_TOKENS = 8_000;

/** 轮内裁剪热前缀空闲冲刷窗口（缓存 TTL 之外才允许改写热前缀；90min > Anthropic 1h 保留） */
export const MID_TURN_TRIM_IDLE_FLUSH_MS = 90 * 60_000;

/**
 * 轮内裁剪回看位置余量（1）：
 * 与既有 lookbackMinIdx 判定同口径（候选 msgIdx ≥ messages.length - lookback 才允许改写），
 * 经 shouldElideUselessResult 的 lookbackMargin 参数复现，保证非计划内容裁剪行为零变化。
 */
export const MID_TURN_TRIM_LOOKBACK_MARGIN = 1;

/** 轮内裁剪计划读保护上下文（存在时计划相关工具结果不参与置空） */
export interface MidTurnTrimPlanProtection {
  /** 工作区根（相对路径解析基准） */
  workspaceRoot: string;
  /** 计划保护根（计划目录/既有计划文件绝对路径） */
  planRoots: readonly string[];
}

/** 轮内裁剪入参（token 上限与工具结果总预算，与轮启动压缩同口径） */
export interface MidTurnTrimOptions {
  /** 历史发送 token 上限（computeCompactTokenLimit 结果） */
  tokenLimit: number;
  /** 跨轮工具结果 token 总预算（有效窗口 × 15%） */
  toolResultBudgetTokens: number;
  /** 最近工具输出保护窗口（token；缺省统一保护窗口，测试可显式调小） */
  protectTokens?: number;
  /** 单次裁剪最小净收益（token；缺省统一最小收益，测试可显式调小） */
  minSavingsTokens?: number;
  /**
   * 热前缀后缀阈值：某工具结果其后全部消息 token 合计超此值，
   * 即属已被 provider 缓存的已发前缀，改写会迫使整段后缀重写（cacheWrite 溢价）。
   * 此类候选仅在「整体估算硬超 tokenLimit」或 cacheCold（空闲超缓存 TTL）时才允许改写；
   * 软预算（toolResultBudgetTokens）超出不触碰。undefined = 无守卫（历史行为）。
   */
  cacheWarmSuffixTokens?: number;
  /**
   * 缓存已冷（线程空闲超缓存 TTL，如 MID_TURN_TRIM_IDLE_FLUSH_MS）：此时改写热前缀不再有代价，
   * 允许更激进裁剪（忽略 cacheWarmSuffixTokens 守卫）。undefined/false = 缓存热（保守）。
   */
  cacheCold?: boolean;
  /**
   * provider 前缀缓存 lookback 位置数（Anthropic 约 20 block；按消息数保守近似）：
   * 仅允许改写最近该条数之内的候选，保证下一请求的缓存查找仍可达已有条目。
   * undefined = 无约束。
   */
  cacheLookbackPositions?: number;
  /** 计划读保护上下文（计划执行期传入；缺省时无计划保护，行为与既有完全一致） */
  planProtection?: MidTurnTrimPlanProtection;
  /**
   * 确定性中段裁剪配置（硬超窗时的无模型第一档，保留头尾与路径/恢复指引）：
   * 缺省启用默认档（8192/4096/1024）；传 false 可关闭，传对象可覆盖阈值档位
   */
  deterministicPrune?: boolean | ToolResultPruneConfig;
  /** 计量上下文：用于按 provider 规则解析单图 token 档（缺省走 256 固定档） */
  tokenContext?: TokenEstimateContext;
}

/** 轮内裁剪结果（copy-on-write：仅被裁剪的消息替换为新引用，其余消息保持原引用） */
export interface MidTurnTrimResult {
  /** 裁剪后的消息数组 */
  messages: Array<Extract<ModelMessage, { role: 'tool' }> | ModelMessage>;
  /** 被裁剪的工具结果条数 */
  trimmedResultCount: number;
  /**
   * 实际被裁剪工具结果的 toolCallId 列表（稳定标识）：
   * 调用方据此把裁剪事实精确记入条目账本，禁止再按「前 N 条消息」近似定位。
   */
  trimmedToolCallIds: string[];
  /**
   * 被裁工具结果的精确替换载荷（toolCallId → 新 output）：
   * 条目账本回放按块替换，保留确定性裁剪头尾/标记与同消息其他结果，避免整条占位覆盖。
   */
  trimmedReplacements: Array<{ toolCallId: string; output: unknown }>;
  /** 释放 token 估算（原值与占位文本的估算差合计） */
  freedTokens: number;
  /**
   * 裁剪死路结论：候选耗尽后整体估算仍超 token 上限。
   * true 表示本步已无可裁剪对象且空间不足——调用方应停驻（跳过后续 step 的重复评估），
   * 待新工具结果到达（切分点出现）后重武装再裁。
   */
  deadEnd: boolean;
}

/** 硬上限逐档收缩下限（字符）：再小就只剩截断标注，模型无法据此继续工作 */
const LATEST_HARD_CAP_FLOOR_CHARS = 2_000;

/**
 * 最新超大工具结果的硬上限截断（纯函数；仅在整体估算硬超 token 上限时使用）：
 * 先按 LAST_TOOL_RESULT_MAX_CHARS 保留首尾（该长度本身即幂等形态），
 * 若整体估算仍超上限（requiredSavingsTokens > 0），逐档减半继续收缩，
 * 直至估算回到上限内或触及下限 LATEST_HARD_CAP_FLOOR_CHARS。
 * 结果恒为「首尾保留 + 中间省略标注」，长度不超过首个档位，重复调用不再变化。
 * @param value 结果正文
 * @param originalTokens 裁剪前的正文 token 估算
 * @param requiredSavingsTokens 仍需释放的 token 数（估算 - 上限；<= 0 表示按首个档位截断即可）
 */
function hardCapLatestToolResult(
  value: string,
  originalTokens: number,
  requiredSavingsTokens: number,
): string {
  let cap = LAST_TOOL_RESULT_MAX_CHARS;
  let capped = middleTruncateToolResult(value, cap);
  // info 首个档位仍不够时逐档减半：单条超大结果必须收敛，否则整步请求必然超窗
  while (
    requiredSavingsTokens > 0 &&
    originalTokens - estimateTextTokens(capped) < requiredSavingsTokens &&
    cap > LATEST_HARD_CAP_FLOOR_CHARS
  ) {
    cap = Math.max(LATEST_HARD_CAP_FLOOR_CHARS, Math.floor(cap / 2));
    capped = middleTruncateToolResult(value, cap);
  }
  return capped;
}

/**
 * 投影单条出站消息内容用于 token 估算：
 * 图片载荷（用户 image / 工具结果 media、file-data）从 JSON 投影中剥离，
 * 只按图片块数量单独计价，避免 base64 字节串被当作纯文本重复计费。
 */
function projectModelMessageContentForEstimate(
  content: unknown,
  imageTokensPerBlock: number,
): { text: string; imageCount: number; imageTokens: number } {
  if (typeof content === 'string') {
    return { text: content, imageCount: 0, imageTokens: 0 };
  }
  let imageCount = 0;
  /** 递归剥离图片载荷字段（保留块类型与其余元数据，保证文本投影结构稳定） */
  const scrub = (value: unknown): unknown => {
    if (Array.isArray(value)) {
      return value.map(scrub);
    }
    if (!value || typeof value !== 'object') {
      return value;
    }
    const record = value as Record<string, unknown>;
    // 用户消息图片块：{ type: 'image', image: ... }
    if (record.type === 'image' && 'image' in record) {
      imageCount += 1;
      const rest: Record<string, unknown> = {};
      for (const [key, entry] of Object.entries(record)) {
        if (key !== 'image') {
          rest[key] = scrub(entry);
        }
      }
      return rest;
    }
    // AI SDK 工具结果内容图片块：{ type: 'media' | 'file-data', data, mediaType }
    if ((record.type === 'media' || record.type === 'file-data') && 'data' in record) {
      imageCount += 1;
      const rest: Record<string, unknown> = {};
      for (const [key, entry] of Object.entries(record)) {
        if (key !== 'data') {
          rest[key] = scrub(entry);
        }
      }
      return rest;
    }
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(record)) {
      out[key] = scrub(entry);
    }
    return out;
  };
  return {
    text: JSON.stringify(scrub(content)),
    imageCount,
    imageTokens: imageCount * imageTokensPerBlock,
  };
}

/**
 * 出站 ModelMessage[] token 估算（与轮内 step 裁剪同口径）：
 * 图片载荷（用户 image / 工具结果 media、file-data）从 JSON 投影剥离并按图片块数单独计价。
 */
export function estimateModelMessagesTokens(
  messages: readonly ModelMessage[],
  context?: TokenEstimateContext,
  imageTokensPerRefOverride?: number,
): number {
  const imageTokensPerBlock =
    imageTokensPerRefOverride ??
    (context?.modelId
      ? resolveUnknownImageTokens({
          modelId: context.modelId,
          vendorId: context.vendorId,
        }) ?? IMAGE_LOW_DETAIL_TOKENS
      : IMAGE_LOW_DETAIL_TOKENS);
  return estimateHistoryTokens(
    messages.map((message) => {
      const projection = projectModelMessageContentForEstimate(
        message.content,
        imageTokensPerBlock,
      );
      return {
        role: message.role,
        content: projection.text,
        ...(projection.imageCount > 0
          ? {
              parts: Array.from({ length: projection.imageCount }, () => ({
                kind: 'image_ref',
              })),
            }
          : {}),
        usage: (message as { usage?: HistoryUsageAnchor }).usage,
      };
    }),
    context,
    imageTokensPerBlock,
  );
}

/** AI SDK 工具结果 content 输出块类型（与 tool-result.output 契约一致） */
type ToolResultContentBlock = Extract<
  Extract<
    Extract<ModelMessage, { role: 'tool' }>['content'][number],
    { type: 'tool-result' }
  >['output'],
  { type: 'content' }
>['value'][number];

/** 判定工具结果内容块是否为图片载体（media / file-data 形态） */
function isImageToolResultBlock(block: unknown): boolean {
  if (!block || typeof block !== 'object') {
    return false;
  }
  const record = block as Record<string, unknown>;
  return (record.type === 'media' || record.type === 'file-data') && 'data' in record;
}

/** 估算工具结果 content 输出的 token（文本按文本计量 + 图片按单图档位计价） */
function estimateToolResultContentTokens(
  blocks: readonly unknown[],
  imageTokensPerBlock: number,
): { tokens: number; textTokens: number; chars: number; text: string; images: number } {
  let textTokens = 0;
  let chars = 0;
  let images = 0;
  const textParts: string[] = [];
  for (const block of blocks) {
    if (!block || typeof block !== 'object') {
      continue;
    }
    const record = block as Record<string, unknown>;
    if (record.type === 'text' && typeof record.text === 'string') {
      textTokens += estimateTextTokens(record.text);
      chars += record.text.length;
      textParts.push(record.text);
    } else if (isImageToolResultBlock(record)) {
      images += 1;
    }
  }
  return {
    tokens: textTokens + images * imageTokensPerBlock,
    textTokens,
    chars,
    text: textParts.join('\n'),
    images,
  };
}

/** 将 content 输出中的图片块替换为占位文本块（保留块顺序与工具配对结构） */
function replaceImageBlocksWithOmission(
  blocks: readonly Record<string, unknown>[],
): Array<Record<string, unknown>> {
  return blocks.map((block) =>
    isImageToolResultBlock(block)
      ? { type: 'text', text: IMAGE_OMISSION_TEXT }
      : { ...block },
  );
}

/**
 * 轮内 step 边界轻量裁剪（纯函数；每步 provider 请求前的轻量治理位）：
 * 整体估算超 token 上限、或工具结果总量超跨轮预算时，
 * 从最旧的工具结果正文开始替换为占位文本，直到双条件达标或候选耗尽。
 * 绝不丢弃消息条目（对话与工具调用参数完整保留，TaskCreate 等挂载锚点不受影响）；
 * 已裁剪过的结果按标记跳过保证幂等；未超限返回 null（零拷贝快路径）。
 */
export function compactModelMessagesForStep(
  messages: readonly ModelMessage[],
  options: MidTurnTrimOptions,
): MidTurnTrimResult | null {
  // info 单图 token 档：按 provider 未知尺寸规则解析，未知 provider 回退 256 固定档
  const imageTokensPerBlock = options.tokenContext?.modelId
    ? resolveUnknownImageTokens({
        modelId: options.tokenContext.modelId,
        vendorId: options.tokenContext.vendorId,
      }) ?? IMAGE_LOW_DETAIL_TOKENS
    : IMAGE_LOW_DETAIL_TOKENS;
  // info 确定性中段裁剪（无模型第一档，缺省启用）：逐条工具结果文本超阈值即保留头尾，
  // info 不要求整请求超窗；显式 false 关闭，对象配置覆盖阈值档位
  const deterministicConfig: ToolResultPruneConfig | undefined =
    typeof options.deterministicPrune === 'object' ? options.deterministicPrune : undefined;
  const deterministic =
    options.deterministicPrune === false
      ? null
      : pruneDeterministicToolResultsForStep(messages, imageTokensPerBlock, deterministicConfig);
  const deterministicMessages =
    deterministic && deterministic.trimmedResultCount > 0 ? deterministic.messages : null;
  const effectiveMessages: readonly ModelMessage[] = deterministicMessages ?? messages;
  const deterministicTrimmedCount = deterministic?.trimmedResultCount ?? 0;
  const deterministicTrimmedToolCallIds = deterministic?.trimmedToolCallIds ?? [];
  const deterministicTrimmedReplacements = deterministic?.trimmedReplacements ?? [];
  const deterministicFreedTokens = deterministic?.freedTokens ?? 0;
  /** 本次确定性预裁剪命中的 toolCallId（预算循环仍可对其继续占位，不再被标记跳过） */
  const deterministicPrunedIds = new Set(deterministicTrimmedToolCallIds);
  // info 宽松投影估算（与轮启动压缩同口径；usage 锚透传，JSON content 摊平近似计量，
  // 图片载荷从投影剥离并按图片块数单独计价，避免 base64 被当作纯文本重复计费）
  const messageProjections = effectiveMessages.map((m) =>
    projectModelMessageContentForEstimate(m.content, imageTokensPerBlock),
  );
  const estimateBefore = estimateHistoryTokensAnchored(
    effectiveMessages.map((m, index) => {
      const projection = messageProjections[index] as {
        text: string;
        imageCount: number;
        imageTokens: number;
      };
      return {
        role: m.role,
        content: projection.text,
        ...(projection.imageCount > 0
          ? { parts: Array.from({ length: projection.imageCount }, () => ({ kind: 'image_ref' })) }
          : {}),
        usage: (m as { usage?: HistoryUsageAnchor }).usage,
      };
    }),
    undefined,
    undefined,
    imageTokensPerBlock,
  );
  // info 仅确定性裁剪命中（预算循环无需再裁）时的返回
  const buildDeterministicResult = (): MidTurnTrimResult | null => {
    if (deterministicTrimmedCount === 0 || deterministicMessages === null) {
      return null;
    }
    return {
      messages: deterministicMessages,
      trimmedResultCount: deterministicTrimmedCount,
      trimmedToolCallIds: deterministicTrimmedToolCallIds,
      trimmedReplacements: deterministicTrimmedReplacements,
      freedTokens: deterministicFreedTokens,
      deadEnd: estimateBefore > options.tokenLimit,
    };
  };
  // info 收集工具结果候选（最旧优先；末位结果为最新轮恒保留；已裁剪标记跳过）
  interface ToolCandidate {
    msgIdx: number;
    partIdx: number;
    toolName: string;
    /** 工具调用 id（裁剪记账的稳定标识） */
    toolCallId: string;
    /** 输出形态：text=纯文本输出 / content=多模态内容块输出 */
    outputKind: 'text' | 'content';
    /** content 输出中图片块数量（0 表示纯文本结果） */
    imageCount: number;
    tokens: number;
    chars: number;
    /** 结果正文（纯文本输出为原文引用，不复制；content 输出为文本块拼接） */
    value: string;
    /**
     * 是否为最新轮结果（最后一条 tool 消息内的结果）：
     * 常规路径恒保留；仅「整体估算硬超窗 + 单条超硬上限」时纳入硬上限截断。
     */
    isLatest: boolean;
    /** 是否落在最近工具输出保护窗口内（统一保护窗口口径） */
    isProtected: boolean;
    /** 配对 tool-call 的调用参数（计划读保护按参数判定；缺省形态无参数） */
    args?: Record<string, unknown>;
  }
  const candidates: ToolCandidate[] = [];
  let toolResultTokens = 0;
  // info 工具调用参数索引（toolCallId → input）：计划读保护需读路径参数，
  // info 仅计划保护上下文存在时构建（无保护路径零开销，行为与既有完全一致）
  const callInputsById = new Map<string, unknown>();
  if (options.planProtection) {
    for (const m of effectiveMessages) {
      if (m.role !== 'assistant' || typeof m.content === 'string') continue;
      for (const part of m.content) {
        if (part.type === 'tool-call') {
          callInputsById.set(part.toolCallId, part.input);
        }
      }
    }
  }
  // info 最后一条 tool 消息的下标（其全部结果视为最新轮，恒保留不裁）
  let lastToolMessageIdx = -1;
  for (let i = 0; i < effectiveMessages.length; i += 1) {
    const m = effectiveMessages[i];
    if (m.role !== 'tool' || typeof m.content === 'string') continue;
    lastToolMessageIdx = i;
    m.content.forEach((part, j) => {
      if (part.type !== 'tool-result') return;
      const rawInput = callInputsById.get(part.toolCallId);
      const shared = {
        msgIdx: i,
        partIdx: j,
        toolName: part.toolName,
        toolCallId: part.toolCallId,
        // info 最新轮/保护窗口标记在收集后统一赋值（扫描期 lastToolMessageIdx 仍在推进）
        isLatest: false,
        isProtected: false,
        ...(rawInput !== undefined && typeof rawInput === 'object' && rawInput !== null
          ? { args: rawInput as Record<string, unknown> }
          : {}),
      };
      if (part.output.type === 'text') {
        toolResultTokens += estimateTextTokens(part.output.value);
        if (
          part.output.value.startsWith(MID_TURN_TRIM_MARKER) ||
          (hasToolResultPruneMarker(part.output.value) &&
            !deterministicPrunedIds.has(part.toolCallId))
        ) {
          return;
        }
        candidates.push({
          ...shared,
          outputKind: 'text',
          imageCount: 0,
          tokens: estimateTextTokens(part.output.value),
          chars: part.output.value.length,
          value: part.output.value,
        });
        return;
      }
      // info 多模态 content 输出（text / media / file-data）：文本按文本计量，图片按单图档位计入预算
      if (part.output.type === 'content' && Array.isArray(part.output.value)) {
        const blocks = part.output.value as ReadonlyArray<unknown>;
        const summary = estimateToolResultContentTokens(blocks, imageTokensPerBlock);
        toolResultTokens += summary.tokens;
        if (
          summary.text.startsWith(MID_TURN_TRIM_MARKER) ||
          (hasToolResultPruneMarker(summary.text) && !deterministicPrunedIds.has(part.toolCallId))
        ) {
          return;
        }
        if (summary.chars === 0 && summary.images === 0) return;
        candidates.push({
          ...shared,
          outputKind: 'content',
          imageCount: summary.images,
          tokens: summary.tokens,
          chars: summary.chars + summary.images,
          value: summary.text,
        });
      }
    });
  }
  // info 硬超窗判定：整体估算超 token 上限（必须裁剪以免 provider 400）
  const hardOver = estimateBefore > options.tokenLimit;
  // info 标记最新轮结果（最后一条 tool 消息内的全部结果）：
  // info 常规路径恒保留，仅在硬超窗 + 单条超硬上限时开硬上限口子
  for (const c of candidates) {
    c.isLatest = c.msgIdx === lastToolMessageIdx;
  }
  // info 最近工具输出保护窗口：与工具输出保护窗口同口径，从最新结果向前累计，
  // info 窗口内结果常规路径不裁；硬超窗时仍放开以保住请求不 400
  const protectTokens = Math.max(0, options.protectTokens ?? PROTECT_RECENT_TOOL_TOKENS);
  const minSavingsTokens = Math.max(0, options.minSavingsTokens ?? MIN_PRUNE_SAVINGS_TOKENS);
  let protectedTokens = 0;
  for (let i = candidates.length - 1; i >= 0; i -= 1) {
    const candidate = candidates[i];
    if (!candidate) {
      continue;
    }
    if (candidate.isLatest || protectedTokens < protectTokens) {
      candidate.isProtected = true;
      protectedTokens += candidate.tokens;
    }
  }
  const effectiveToolBudget = Math.max(
    options.toolResultBudgetTokens,
    protectTokens,
  );
  // info 常规路径只裁保护窗口之外的旧结果；硬超窗时全部非最新结果都可裁
  // info （单条超大最新结果仍走下方硬上限分支，避免无候选可裁误判死路）
  const trimmable = hardOver
    ? candidates.filter(
        (c) =>
          !c.isLatest ||
          c.chars > LAST_TOOL_RESULT_MAX_CHARS ||
          (c.outputKind === 'content' && c.imageCount > 0),
      )
    : candidates.filter((c) => !c.isProtected);
  // info 快路径：未硬超窗且工具结果未超保护窗口时无需预算裁剪（确定性裁剪仍返回）
  if (!hardOver && toolResultTokens <= effectiveToolBudget) {
    return buildDeterministicResult();
  }
  if (trimmable.length === 0) {
    return buildDeterministicResult();
  }
  // info 最小收益门禁：常规路径下收益不足 20k 不裁（与 最小裁剪收益同口径）
  if (!hardOver) {
    const potentialSavings = trimmable.reduce((acc, c) => acc + c.tokens, 0);
    if (potentialSavings < minSavingsTokens) {
      return buildDeterministicResult();
    }
  }
  // info 裁剪循环：从最旧开始替换直至「工具结果总量回到预算内 且 整体估算回到上限内」
  let freed = 0;
  let trimmedCount = 0;
  // info 被裁剪结果的稳定标识（供调用方精确记账）
  const trimmedToolCallIds: string[] = [];
  // info 被裁剪结果的精确替换载荷（供条目账本按 toolCallId 回放）
  const trimmedReplacements: Array<{ toolCallId: string; output: unknown }> = [];
  const nextMessages: ModelMessage[] = effectiveMessages.slice();
  // info 按需拷贝缓存：同一条 tool 消息的多个结果被裁时只拷贝一次
  const clonedByIndex = new Map<number, Extract<ModelMessage, { role: 'tool' }>>();
  // info 热前缀后缀阈值：逐候选计算其后全部消息 token 合计，
  // info 超阈值即属已被 provider 缓存的已发前缀，改写会迫使其后整段后缀重写（cacheWrite 溢价）；
  // info 此类候选仅「整体估算硬超 tokenLimit」时才允许改写，软预算超出不触碰，保住前缀缓存
  const warmThreshold = options.cacheWarmSuffixTokens;
  // info 允许改写热前缀：硬超窗（必须腾空间）或缓存已冷（空闲超 TTL，改写免费）
  const allowWarm = hardOver || options.cacheCold === true;
  // info lookback 下限：仅允许改写最近 cacheLookbackPositions 条之内的候选（保下一请求缓存查找可达）
  // info 后缀 token 表：suffix[i] = 下标 i 之后全部消息 token 合计（自尾向前累加）
  const suffixTokens: number[] | null =
    warmThreshold === undefined
      ? null
      : (() => {
          const per = effectiveMessages.map((_m, index) => {
            const projection = messageProjections[index] as {
              text: string;
              imageTokens: number;
            };
            return estimateTextTokens(projection.text) + projection.imageTokens;
          });
          const suffix = new Array<number>(effectiveMessages.length).fill(0);
          let run = 0;
          for (let i = effectiveMessages.length - 1; i >= 0; i -= 1) {
            suffix[i] = run;
            run += per[i];
          }
          return suffix;
        })();
  for (const cand of trimmable) {
    if (
      toolResultTokens - freed <= effectiveToolBudget &&
      estimateBefore - freed <= options.tokenLimit
    ) {
      break;
    }
    // info 最新轮超大结果（仅硬超窗纳入）不做无用结果判定：
    // info 它不是 useless，只是单条体量顶爆请求，直接走首尾硬上限截断（下方替换分支）
    if (!cand.isLatest) {
      // info 无用结果置空判定（纯函数，elide 决策点）：
      // info 计划读保护（protectedResult）+ 热前缀守卫 + lookback 约束统一收敛；
      // info 守卫口径经 warmSuffixTokens/lookbackMargin 显式透传，非计划内容决策与既有实现逐字节一致
      const elide = shouldElideUselessResult({
        // 候选之后剩余位置数（provider 位置计数口径的消息数近似）
        suffixPositions: effectiveMessages.length - 1 - cand.msgIdx,
        ...(options.cacheLookbackPositions !== undefined
          ? { lookback: options.cacheLookbackPositions }
          : {}),
        idledPastCacheLifetime: options.cacheCold === true,
        ...(suffixTokens !== null ? { suffixTokens: suffixTokens[cand.msgIdx] } : {}),
        // 计划保护：计划族工具/计划路径读取/计划路径命令产物永不置空（缺省无保护上下文即 false）
        protectedResult: isPlanProtectedToolResult({
          tool: cand.toolName,
          ...(cand.args ? { args: cand.args } : {}),
          ...(options.planProtection?.workspaceRoot !== undefined
            ? { workspaceRoot: options.planProtection.workspaceRoot }
            : {}),
          ...(options.planProtection ? { planRoots: options.planProtection.planRoots } : {}),
        }),
        // 轮内守卫口径：阈值显式透传（null=无守卫），余量 1 与既有 lookbackMinIdx 判定同口径
        warmSuffixTokens: warmThreshold === undefined ? null : warmThreshold,
        ...(allowWarm ? { allowWarmRewrite: true } : {}),
        lookbackMargin: MID_TURN_TRIM_LOOKBACK_MARGIN,
      });
      if (!elide) {
        // info 受保护结果 / 热前缀候选 / lookback 之外：跳过（仅裁冷尾部，避免改写已发缓存前缀）
        continue;
      }
    }
    // info 当前结果正文（同一条消息的多个结果可已被克隆改写，一律取最新引用）
    const source = nextMessages[cand.msgIdx] as Extract<ModelMessage, { role: 'tool' }>;
    const sourcePart = source.content[cand.partIdx];
    if (sourcePart.type !== 'tool-result') {
      continue;
    }
    // info 确定性中段裁剪配置（未开启/缺省走默认档）
    const pruneConfig =
      typeof options.deterministicPrune === 'object' ? options.deterministicPrune : undefined;
    let replacementPart: typeof sourcePart;
    let replacementTokens: number;
    if (cand.outputKind === 'text') {
      if (sourcePart.output.type !== 'text') {
        continue;
      }
      const originalValue = sourcePart.output.value;
      // info 确定性中段裁剪（硬超窗无模型第一档）：超阈值结果保留头尾，仍不达标时最新结果再走硬上限收缩
      const deterministicOutcome =
        hardOver && options.deterministicPrune !== false
          ? pruneToolResultText(originalValue, pruneConfig)
          : null;
      // info 替换文本：硬超窗优先确定性裁剪，其次最新超大结果按硬上限首尾截断（30k 起步，仍超则逐档收缩）；其余走占位摘要
      let replacement: string;
      if (deterministicOutcome) {
        if (cand.isLatest) {
          const prunedTokens = estimateTextTokens(deterministicOutcome.text);
          const remainingRequired =
            estimateBefore - freed - options.tokenLimit - (cand.tokens - prunedTokens);
          replacement =
            remainingRequired > 0
              ? hardCapLatestToolResult(deterministicOutcome.text, prunedTokens, remainingRequired)
              : deterministicOutcome.text;
        } else {
          replacement = deterministicOutcome.text;
        }
      } else {
        replacement = cand.isLatest
          ? hardCapLatestToolResult(
              originalValue,
              cand.tokens,
              estimateBefore - freed - options.tokenLimit,
            )
          : buildMidTurnTrimPlaceholder(cand.toolName, cand.chars);
      }
      // info 幂等：最新结果已是硬上限形态（长度未超档位）或无净缩减时跳过，不记账也不克隆
      if (cand.isLatest && replacement === originalValue) {
        continue;
      }
      replacementPart = {
        ...sourcePart,
        output: { type: 'text', value: replacement },
      };
      replacementTokens = estimateTextTokens(replacement);
    } else {
      // info 多模态 content 输出：确定性裁剪仅处理文本块，图片块在仍缺空间时按最旧候选占位或最新结果兜底替换；
      // info 任何形态都保留 tool-result 配对结构与 toolCallId
      if (sourcePart.output.type !== 'content' || !Array.isArray(sourcePart.output.value)) {
        continue;
      }
      const sourceBlocks = sourcePart.output.value as ReadonlyArray<Record<string, unknown>>;
      const sourceSummary = estimateToolResultContentTokens(sourceBlocks, imageTokensPerBlock);
      let nextBlocks: Array<Record<string, unknown>> | null = null;
      let nextTextOutput: string | null = null;
      if (hardOver && options.deterministicPrune !== false) {
        const pruned = pruneToolResultContentBlocks(
          sourceBlocks as ReadonlyArray<Record<string, unknown> & { type: string }>,
          pruneConfig,
        );
        if (pruned) {
          nextBlocks = pruned.blocks;
        }
      }
      if (nextBlocks !== null && cand.isLatest) {
        // info 最新 content 结果：文本裁剪后仍缺空间时先剔除图片占位，仍不足再把文本收缩为硬上限文本输出
        const afterPruneTokens = estimateToolResultContentTokens(
          nextBlocks,
          imageTokensPerBlock,
        ).tokens;
        const remainingRequired =
          estimateBefore - freed - options.tokenLimit - (cand.tokens - afterPruneTokens);
        if (remainingRequired > 0) {
          const withoutImages = replaceImageBlocksWithOmission(nextBlocks);
          const withoutImageSummary = estimateToolResultContentTokens(
            withoutImages,
            imageTokensPerBlock,
          );
          const remainingAfterImages =
            estimateBefore -
            freed -
            options.tokenLimit -
            (cand.tokens - withoutImageSummary.tokens);
          if (remainingAfterImages > 0 && withoutImageSummary.chars > 0) {
            const capped = hardCapLatestToolResult(
              withoutImageSummary.text,
              withoutImageSummary.tokens,
              remainingAfterImages,
            );
            if (capped !== withoutImageSummary.text) {
              nextTextOutput = capped;
            } else {
              nextBlocks = withoutImages;
            }
          } else {
            nextBlocks = withoutImages;
          }
        }
      }
      if (nextBlocks === null && nextTextOutput === null) {
        if (cand.isLatest) {
          // info 最新 content 结果未命中文本裁剪且无图可剔：保持原样
          if (sourceSummary.images === 0) {
            continue;
          }
          const withoutImages = replaceImageBlocksWithOmission(sourceBlocks);
          const withoutImageSummary = estimateToolResultContentTokens(
            withoutImages,
            imageTokensPerBlock,
          );
          const remainingRequired =
            estimateBefore -
            freed -
            options.tokenLimit -
            (cand.tokens - withoutImageSummary.tokens);
          if (remainingRequired > 0 && withoutImageSummary.chars > 0) {
            const capped = hardCapLatestToolResult(
              withoutImageSummary.text,
              withoutImageSummary.tokens,
              remainingRequired,
            );
            if (capped !== withoutImageSummary.text) {
              nextTextOutput = capped;
            } else {
              nextBlocks = withoutImages;
            }
          } else {
            nextBlocks = withoutImages;
          }
        } else {
          // info 旧 content 结果：无确定性文本裁剪成果时整条替换为占位文本（图片结果纳入回收）
          nextTextOutput = buildMidTurnTrimPlaceholder(cand.toolName, cand.chars);
        }
      }
      if (nextTextOutput !== null) {
        replacementPart = {
          ...sourcePart,
          output: { type: 'text', value: nextTextOutput },
        };
        replacementTokens = estimateTextTokens(nextTextOutput);
      } else {
        const blocks: Array<Record<string, unknown>> = nextBlocks ?? [...sourceBlocks];
        if (cand.isLatest && JSON.stringify(blocks) === JSON.stringify(sourceBlocks)) {
          continue;
        }
        replacementPart = {
          ...sourcePart,
          output: {
            ...sourcePart.output,
            value: blocks as unknown as ToolResultContentBlock[],
          },
        };
        replacementTokens = estimateToolResultContentTokens(blocks, imageTokensPerBlock).tokens;
      }
    }
    let target = clonedByIndex.get(cand.msgIdx);
    if (!target) {
      target = { role: 'tool', content: [...source.content] };
      clonedByIndex.set(cand.msgIdx, target);
      nextMessages[cand.msgIdx] = target;
    }
    target.content[cand.partIdx] = replacementPart;
    freed += cand.tokens - replacementTokens;
    trimmedCount += 1;
    trimmedToolCallIds.push(cand.toolCallId);
    trimmedReplacements.push({
      toolCallId: cand.toolCallId,
      output: replacementPart.output,
    });
  }
  if (trimmedCount === 0) return buildDeterministicResult();
  // info 合并两阶段替换载荷：同一 toolCallId 以后一阶段（预算裁剪）结果为准，
  // info 计数按受影响结果去重，避免同一结果在确定性裁剪与预算占位中被重复计数
  const mergedOutputs = new Map<string, unknown>();
  const mergedIds: string[] = [];
  for (const replacement of deterministicTrimmedReplacements) {
    if (!mergedOutputs.has(replacement.toolCallId)) {
      mergedIds.push(replacement.toolCallId);
    }
    mergedOutputs.set(replacement.toolCallId, replacement.output);
  }
  for (const replacement of trimmedReplacements) {
    if (!mergedOutputs.has(replacement.toolCallId)) {
      mergedIds.push(replacement.toolCallId);
    }
    mergedOutputs.set(replacement.toolCallId, replacement.output);
  }
  return {
    messages: nextMessages,
    trimmedResultCount: mergedIds.length,
    trimmedToolCallIds: mergedIds,
    trimmedReplacements: mergedIds.map((toolCallId) => ({
      toolCallId,
      output: mergedOutputs.get(toolCallId),
    })),
    freedTokens: deterministicFreedTokens + Math.max(0, freed),
    // info 死路结论：候选耗尽后残余估算仍超上限（仅预算达标、整体仍超限同样算死路）
    deadEnd: estimateBefore - freed > options.tokenLimit,
  };
}

/** @import 展开深度上限（递归层数；IDE MAX_AT_IMPORT_DEPTH 同值） */
export const MAX_RULE_IMPORT_DEPTH = 5;

/** @import token 匹配：@ 位于行首或空白/开括号/引号之后（邮箱等散文不触发），token 不含空白与反引号 */
const RULE_IMPORT_TOKEN_PATTERN = /(^|[\s([{<"'])@([^\s`'"]+)/g;

/** @import token 尾部标点剥离集（匹配后剥离，保留在替换文本之后） */
const RULE_IMPORT_TRAILING_PUNCT = /[.,;:!?)\]}"']+$/;

/** fence 标记行检测（``` 或 ~~~ 开头，允许前导空白） */
function isRuleImportFenceLine(line: string): boolean {
  return /^\s*(```|~~~)/.test(line);
}

/**
 * 按 fence 分段：仅非 fence 段做 token 展开（fenced code block 内 @ 不展开）。
 * @returns 段列表（fenced 标记 + 原文；拼接后与输入逐字节一致）
 */
function splitFenceSegments(content: string): Array<{ fenced: boolean; text: string }> {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const segments: Array<{ fenced: boolean; text: string }> = [];
  let current: string[] = [];
  let inFence = false;
  const flush = (): void => {
    if (current.length > 0) {
      segments.push({ fenced: inFence, text: current.join('\n') });
      current = [];
    }
  };
  for (const line of lines) {
    if (isRuleImportFenceLine(line)) {
      // info fence 开/闭行归属当前段（保持字节一致），随后翻转状态并切段
      current.push(line);
      flush();
      inFence = !inFence;
      continue;
    }
    if (inFence !== segments.at(-1)?.fenced && current.length === 0) {
      // info 上一段 flush 后新段开始：同步 fence 状态
    }
    current.push(line);
  }
  flush();
  return segments;
}

/**
 * 非 fence 段内展开 @token：inline code span（反引号奇偶扫描）内不展开；
 * 命中则内联目标全文（目标内 @ 递归展开，相对目标文件目录解析）
 */
function expandTokensInPlainSegment(
  text: string,
  baseDir: string,
  loader: (absPath: string) => string | null,
  depth: number,
  visited: Set<string>,
): string {
  let inInlineCode = false;
  return text.replace(
    RULE_IMPORT_TOKEN_PATTERN,
    (match, prefix: string, rawToken: string, offset: number): string => {
      // info inline code 奇偶扫描：` 出现次数奇偶决定当前是否处于 code span
      const backtickCount = (text.slice(0, offset).match(/`/g) ?? []).length;
      inInlineCode = backtickCount % 2 === 1;
      if (inInlineCode) {
        return match;
      }
      // info 尾部标点剥离（标点保留在替换文本之后，不参与路径）
      const trailing = rawToken.match(RULE_IMPORT_TRAILING_PUNCT)?.[0] ?? '';
      const token = trailing ? rawToken.slice(0, rawToken.length - trailing.length) : rawToken;
      // info 路径解析：~/ → home；绝对路径原样；相对以导入文件自身目录为基准
      const absPath = token.startsWith('~/')
        ? `${os.homedir().replace(/\\/g, '/')}/${token.slice(2)}`
        : path.isAbsolute(token)
          ? token.replace(/\\/g, '/')
          : path.resolve(baseDir, token).replace(/\\/g, '/');
      // info 深度拦截：下一跳将超限时保留原 token（不内联目标内容）
      if (depth + 1 >= MAX_RULE_IMPORT_DEPTH) {
        return `${prefix}@${token}${trailing}`;
      }
      const key = absPath.toLowerCase();
      // info 循环引用：整棵展开树共享 visited，命中静默保留原 token
      if (visited.has(key)) {
        return `${prefix}@${token}${trailing}`;
      }
      const target = loader(absPath);
      if (target === null) {
        // info 缺失/不可读：保留原 @token 文本
        return `${prefix}@${token}${trailing}`;
      }
      visited.add(key);
      const expanded = expandRuleImports(
        target,
        path.dirname(absPath),
        loader,
        depth + 1,
        visited,
        absPath,
      );
      return `${prefix}${expanded}${trailing}`;
    },
  );
}

/**
 * 规则文件 @import 递归展开（IDE at-imports 同语义）：
 * token 逐个解析（相对 baseDir）；命中则内联展开目标全文（目标内 @ 继续递归）；
 * fence/inline code 内不展开、循环静默跳过、缺失/超深保留原 token、尾标点保留在替换文本之后
 * @param content 规则文件正文
 * @param baseDir 该文件自身目录（相对导入基准）
 * @param loader 文件读取注入（absPath → 内容；null=缺失/不可读）
 * @param depth 当前递归深度（调用方缺省 0）
 * @param visited 已展开文件集合（整棵展开树共享；缺省新建；源文件路径应预先注册防自引用）
 * @param sourcePath 源文件绝对路径（注册进 visited 防自引用；缺省不注册）
 */
export function expandRuleImports(
  content: string,
  baseDir: string,
  loader: (absPath: string) => string | null,
  depth = 0,
  visited: Set<string> = new Set(),
  sourcePath?: string,
): string {
  // info 源文件注册（防自引用：导入链回到源文件时保留原 token）
  if (sourcePath) {
    visited.add(sourcePath.replace(/\\/g, '/').toLowerCase());
  }
  if (depth >= MAX_RULE_IMPORT_DEPTH) {
    return content;
  }
  // info 按 fence 分段：仅非 fence 段做 token 展开（拼接后与输入逐字节一致）
  return splitFenceSegments(content)
    .map((seg) =>
      seg.fenced
        ? seg.text
        : expandTokensInPlainSegment(seg.text, baseDir, loader, depth, visited),
    )
    .join('\n');
}

/**
 * 模型上下文窗口解析（能力缓存 defer 后取四级）：
 * env YUNA_MAX_CONTEXT_TOKENS > 模型名 [1m] 后缀（1M 上下文标记）> 用户条目手填 > 模型家族启发式；
 * 全部未命中返回 undefined（调用方保留既定缺省窗口，行为不回退）
 */
export function resolveModelContextWindow(
  modelId: string,
  userContextWindowTokens: number | undefined,
): number | undefined {
  const env = parseInt(process.env.YUNA_MAX_CONTEXT_TOKENS || '', 10);
  if (Number.isFinite(env) && env > 0) {
    return env;
  }
  if (/\[1m\]/i.test(modelId)) {
    return 1_000_000;
  }
  if (
    typeof userContextWindowTokens === 'number' &&
    Number.isFinite(userContextWindowTokens) &&
    userContextWindowTokens > 0
  ) {
    return Math.floor(userContextWindowTokens);
  }
  return heuristicContextWindowTokens(modelId);
}

/**
 * 保留区 token 预算（统一保留尾部预算）：
 * 压缩后保留尾部最多该数量的 token——保留区足够大时，
 * 「新增内容 < 触发超限量」的下一轮未超限早退，不再重复压缩（保护前缀缓存）
 */
export const COMPACT_RECENT_KEEP_TOKENS = 20_000;

/**
 * 计算保留尾部的起始索引（token 预算制，统一保留尾部语义）：
 * 从尾部往前累计消息 token，贴近保留预算即停；条数上限 recentKeep 仅作次级约束
 * （防单条巨消息占满预算）。保留预算取 min(COMPACT_RECENT_KEEP_TOKENS, tokenLimit × 40%)，
 * 小窗口随阈值收缩；至少保留 1 条。随后前移到 user 消息边界（保留尾部以用户消息开头，
 * 不拦腰截断轮次），无可用 user 边界时回退 token 起点，最终收敛到 [0, length-1]
 */
export function computeRetainStart(
  history: CompactHistoryItem[],
  recentKeep: number,
  tokenLimit: number,
): number {
  // info 空历史无可保留/压缩，直接返回 0（防御导出函数被外部以空数组调用）
  if (history.length === 0) {
    return 0;
  }
  // info 保留预算：固定 20k 与阈值比例取较小（小窗口下随阈值收缩，防保留区吃掉压缩空间）
  const retainBudget = Math.max(
    1,
    Math.min(COMPACT_RECENT_KEEP_TOKENS, Math.floor(tokenLimit * 0.4)),
  );
  let acc = 0;
  let start = history.length - 1;
  for (let i = 0; i < recentKeep && history.length - 1 - i >= 0; i += 1) {
    const idx = history.length - 1 - i;
    const tokens = estimateHistoryTokens([history[idx]]);
    // info 首条恒保留（单条再大也先保最新）；其后累计超预算即停
    if (i > 0 && acc + tokens > retainBudget) {
      break;
    }
    acc += tokens;
    start = idx;
  }
  // info 前移到 user 消息边界；找不到则回退 token 起点
  for (let j = start; j < history.length; j += 1) {
    if (history[j].role === 'user') {
      start = j;
      break;
    }
  }
  return Math.max(0, Math.min(start, history.length - 1));
}

/** 自动 shake：保护最近上下文的 token 窗口（与机械丢弃配套，避免丢掉正在工作的结果） */
export const SHAKE_PROTECT_RECENT_TOKENS = 16_000;

/** 自动 shake 的最小收益门槛（低于该值不值得改写前缀缓存） */
export const SHAKE_MIN_SAVINGS_TOKENS = 4_000;

/** 救援 shake 不保护任何最近内容：死路时允许丢弃最新超大结果 */
export const RESCUE_SHAKE_PROTECT_TOKENS = 0;

/** shake 占位文本前缀（结构化/兼容 XML 两条路径共用，便于再次识别跳过） */
export const SHAKE_PLACEHOLDER_PREFIX = '[Stale result elided - ';

/** 构造 shake 占位文本（保留原结果 token 规模，便于模型理解被丢弃的体量） */
export function buildShakePlaceholder(tokens: number): string {
  return `${SHAKE_PLACEHOLDER_PREFIX}~${tokens} tokens]`;
}

/** 文本块级 shake 占位前缀（仅替换代码块/XML 块，保留块外正文） */
export const SHAKE_BLOCK_PLACEHOLDER_PREFIX = '[Stale block elided - ';

/** 构造块级 shake 占位文本 */
export function buildShakeBlockPlaceholder(tokens: number): string {
  return `${SHAKE_BLOCK_PLACEHOLDER_PREFIX}~${tokens} tokens]`;
}

/** 块级 shake 的最小块 token 门槛：小块保留，避免碎片化改写前缀 */
export const SHAKE_FENCE_MIN_TOKENS = 400;

/** 可丢弃文本块的字符区间（含围栏/标签本身，不含行尾换行） */
export interface ShakableTextBlockRange {
  start: number;
  end: number;
}

/** 顶层 XML 开标签（仅小写标签名，行首无缩进时生效） */
const SHAKE_BLOCK_OPENING_TAG_RE = /^<([a-z_-]+)(?:\s+[^>]*)?>$/;

/** 顶层 XML 闭标签（仅小写标签名，行首无缩进时生效） */
const SHAKE_BLOCK_CLOSING_TAG_RE = /^<\/([a-z_-]+)>$/;

/** 合并重叠区间：保留起点更早的外层区间，避免重复替换 */
function mergeShakableRanges(ranges: ShakableTextBlockRange[]): ShakableTextBlockRange[] {
  if (ranges.length <= 1) {
    return ranges;
  }
  const sorted = [...ranges].sort((a, b) => a.start - b.start);
  const kept: ShakableTextBlockRange[] = [];
  let lastEnd = -1;
  for (const range of sorted) {
    if (range.start < lastEnd) {
      continue;
    }
    kept.push(range);
    lastEnd = range.end;
  }
  return kept;
}

/**
 * 定位文本中的可丢弃块：完整围栏代码块与顶层 XML 元素。
 * - 未闭合的围栏/标签不产生区间；
 * - 围栏内的 XML 不识别，避免嵌套误判；
 * - 返回区间按起点升序，调用方应从后往前替换以保持偏移有效。
 */
export function scanShakableTextBlocks(
  text: string,
  minTokens: number = SHAKE_FENCE_MIN_TOKENS,
): ShakableTextBlockRange[] {
  const ranges: ShakableTextBlockRange[] = [];
  let inFence = false;
  let fenceStart = -1;
  const tagStack: string[] = [];
  let xmlStart = -1;
  let lineStart = 0;
  for (let i = 0; i <= text.length; i += 1) {
    if (i !== text.length && text[i] !== '\n') {
      continue;
    }
    const line = text.slice(lineStart, i);
    const lineEnd = i;
    const trimmedStart = line.trimStart();
    const isFenceLine = trimmedStart.startsWith('```') || trimmedStart.startsWith('~~~');
    if (isFenceLine) {
      if (!inFence) {
        inFence = true;
        fenceStart = lineStart;
      } else {
        inFence = false;
        ranges.push({ start: fenceStart, end: lineEnd });
        fenceStart = -1;
      }
      lineStart = i + 1;
      continue;
    }
    if (!inFence) {
      const isTopLevelLine = line.length === trimmedStart.length;
      if (isTopLevelLine) {
        const opening = SHAKE_BLOCK_OPENING_TAG_RE.exec(trimmedStart);
        if (opening) {
          if (tagStack.length === 0) {
            xmlStart = lineStart;
          }
          tagStack.push(opening[1]);
        } else {
          const closing = SHAKE_BLOCK_CLOSING_TAG_RE.exec(trimmedStart);
          if (closing && tagStack.length > 0 && tagStack[tagStack.length - 1] === closing[1]) {
            tagStack.pop();
            if (tagStack.length === 0 && xmlStart >= 0) {
              ranges.push({ start: xmlStart, end: lineEnd });
              xmlStart = -1;
            }
          }
        }
      }
    }
    lineStart = i + 1;
  }
  return mergeShakableRanges(ranges).filter((range) => {
    return estimateTextTokens(text.slice(range.start, range.end)) >= minTokens;
  });
}

/** 块级丢弃结果：替换后的文本、释放 token 数与替换块数 */
interface ShakeTextBlocksResult {
  text: string;
  freedTokens: number;
  elidedBlocks: number;
}

/** 替换文本中的可丢弃块：从后往前写入，保留块外正文 */
function shakeTextBlocks(text: string, minTokens: number): ShakeTextBlocksResult {
  const ranges = scanShakableTextBlocks(text, minTokens);
  if (ranges.length === 0) {
    return { text, freedTokens: 0, elidedBlocks: 0 };
  }
  let output = text;
  let freedTokens = 0;
  for (let i = ranges.length - 1; i >= 0; i -= 1) {
    const range = ranges[i];
    const tokens = estimateTextTokens(text.slice(range.start, range.end));
    const placeholder = buildShakeBlockPlaceholder(tokens);
    output = output.slice(0, range.start) + placeholder + output.slice(range.end);
    freedTokens += tokens - estimateTextTokens(placeholder);
  }
  return { text: output, freedTokens, elidedBlocks: ranges.length };
}

/** shake 结果（changed=false 时 items 保持原引用） */
export interface ShakeHistoryResult {
  items: CompactHistoryItem[];
  changed: boolean;
  trimmedResultCount: number;
  /** 被块级丢弃的代码块/XML 块数量 */
  elidedBlockCount: number;
  freedTokens: number;
}

/** shake 候选工具结果是否受保护（skill/artifact 读取、计划产物不可丢弃） */
function isShakeProtectedTool(tool: string, args?: Record<string, unknown>): boolean {
  if (tool === 'plan_submit_draft' || tool === 'ask_plan_question') {
    return true;
  }
  if (tool === 'read') {
    const rawPath = typeof args?.path === 'string' ? args.path : '';
    if (
      rawPath.startsWith('skill://') ||
      rawPath.startsWith('local://') ||
      rawPath.startsWith('artifact://')
    ) {
      return true;
    }
    if (rawPath.includes('.yuna/plans') || rawPath.includes('.yuna\\plans')) {
      return true;
    }
  }
  return false;
}

/**
 * 机械丢弃工具结果文本（shake）：
 * - 只替换正文为短占位，保留消息、工具调用 id/参数与结构化图片块；
 * - 按 protectTokens 保护最近窗口；救援模式传 0 可丢弃最新超大结果；
 * - 收益低于 minSavingsTokens 时原样返回，避免小收益改写前缀缓存。
 */
export function shakeHistoryForModelSend(
  history: CompactHistoryItem[],
  options: {
    /** 保护最近 token 窗口；0 表示不保护（救援模式） */
    protectTokens?: number;
    /** 最小收益（token）；0 表示只要有正收益即执行 */
    minSavingsTokens?: number;
  } = {},
): ShakeHistoryResult {
  const protectTokens = Math.max(0, options.protectTokens ?? SHAKE_PROTECT_RECENT_TOKENS);
  const minSavingsTokens = Math.max(0, options.minSavingsTokens ?? SHAKE_MIN_SAVINGS_TOKENS);
  // info 从尾部累计保护窗口，起点之前的消息才允许丢弃；保护 0 时全部消息均可裁剪
  let protectStart = history.length;
  if (protectTokens > 0) {
    let acc = 0;
    protectStart = history.length;
    for (let i = history.length - 1; i >= 0; i -= 1) {
      acc += estimateHistoryTokens([history[i]]);
      protectStart = i;
      if (acc >= protectTokens) {
        break;
      }
    }
  }
  let freedTokens = 0;
  let trimmedResultCount = 0;
  let elidedBlockCount = 0;
  let next: CompactHistoryItem[] | null = null;
  for (let i = 0; i < protectStart; i += 1) {
    const item = history[i];
    // info 用户消息只做块级丢弃：保留需求正文，丢弃旧的大代码块/XML 块
    if (item.role === 'user') {
      const shaken = shakeTextBlocks(item.content, SHAKE_FENCE_MIN_TOKENS);
      if (shaken.elidedBlocks > 0) {
        freedTokens += shaken.freedTokens;
        elidedBlockCount += shaken.elidedBlocks;
        if (!next) {
          next = [...history];
        }
        next[i] = { ...item, content: shaken.text };
      }
      continue;
    }
    if (item.role !== 'assistant') {
      continue;
    }
    const structured = parseAgentAssistantPayload(item.content);
    let replacedContent: string | null = null;
    if (structured) {
      let changed = false;
      const parts = structured.parts.map((part) => {
        // info assistant 正文按块丢弃：只丢旧的大代码块/XML 块，保留叙述正文
        if (part.type === 'text') {
          const shaken = shakeTextBlocks(part.text, SHAKE_FENCE_MIN_TOKENS);
          if (shaken.elidedBlocks === 0) {
            return part;
          }
          changed = true;
          freedTokens += shaken.freedTokens;
          elidedBlockCount += shaken.elidedBlocks;
          return { ...part, text: shaken.text };
        }
        if (part.type !== 'tool' || part.resultStructured !== undefined) {
          return part;
        }
        if (typeof part.result !== 'string' || part.result.length === 0) {
          return part;
        }
        if (isShakeProtectedTool(part.name, part.args)) {
          return part;
        }
        const tokens = estimateTextTokens(part.result);
        const placeholder = buildShakePlaceholder(tokens);
        const saved = tokens - estimateTextTokens(placeholder);
        if (saved <= 0) {
          return part;
        }
        changed = true;
        freedTokens += saved;
        trimmedResultCount += 1;
        return { ...part, result: placeholder };
      });
      if (changed) {
        replacedContent = stringifyAgentAssistantPayload({ ...structured, parts });
      }
    } else {
      // info 兼容旧版 XML 工具结果：整段保留标签，只替换正文
      const replaced = item.content.replace(
        /<tool_result tool="([^"]*)" success="([^"]*)">([\s\S]*?)<\/tool_result>\n?/g,
        (full, tool: string, success: string, body: string) => {
          if (isShakeProtectedTool(tool)) {
            return full;
          }
          const tokens = estimateTextTokens(body);
          const placeholder = buildShakePlaceholder(tokens);
          const saved = tokens - estimateTextTokens(placeholder);
          if (saved <= 0) {
            return full;
          }
          freedTokens += saved;
          trimmedResultCount += 1;
          return `<tool_result tool="${tool}" success="${success}">${placeholder}</tool_result>\n`;
        },
      );
      if (replaced !== item.content) {
        replacedContent = replaced;
      }
    }
    if (replacedContent !== null) {
      if (!next) {
        next = [...history];
      }
      next[i] = { ...item, content: replacedContent };
    }
  }
  if (freedTokens < minSavingsTokens || !next) {
    return {
      items: history,
      changed: false,
      trimmedResultCount: 0,
      elidedBlockCount: 0,
      freedTokens: 0,
    };
  }
  return { items: next, changed: true, trimmedResultCount, elidedBlockCount, freedTokens };
}

/**
 * 三级上下文压缩（纯函数；不修改输入数组，落库原文由调用方保证不变）：
 * 0. 常规单轮工具结果预算（P1 行为保留：未压缩也裁剪超长结果正文，无变化时保持原引用）
 * L1 microcompact：估算超限时对压缩区间逐步收紧单轮预算
 * L2 summary：summaryText 非空时将被压缩区间（0..keepStart）替换为单条 user 摘要消息
 * L3 fallback：丢最旧直到达标（不越过保留区间），注入压缩标记说明
 * 补充步骤：压缩已触发时对全量历史执行 superseded read 裁剪（同路径旧读占位替换），
 * 不单独触发——未压缩请求不执行，避免额外破坏 prompt cache 前缀
 * @param history 原始历史（只读，不做任何修改）
 * @param options.tokenLimit 发往模型历史的 token 上限
 * @param options.recentKeep 保留尾部最多消息条数（token 预算内的最近条数）
 * @param options.summaryText L2 摘要文本（null/空串时跳过 L2 直接 L3）
 * @param options.toolResultBudgetTokens 跨轮工具结果总预算（token；缺省走 HISTORY_TOOL_RESULT_BUDGET_TOKENS_DEFAULT）
 * @param options.force 强制压缩（跳过未超限早退，供 /compact 命令与持久化压缩使用）
 */
export function compactHistoryForSend(
  history: CompactHistoryItem[],
  options: {
    tokenLimit: number;
    recentKeep: number;
    summaryText?: string | null;
    toolResultBudgetTokens?: number;
    force?: boolean;
    /** provider/model 身份：用于按厂商规则计入历史 image_ref（缺省走固定档） */
    imageTokenTarget?: ImageTokenTarget;
    /**
     * 确定性工具结果中段裁剪开关：缺省启用默认档（8192/4096/1024），
     * 传 false 关闭，传对象覆盖阈值档位；在主路径早退前对全部历史执行
     */
    deterministicPrune?: boolean | ToolResultPruneConfig;
  },
): CompactResult {
  const { tokenLimit, recentKeep, summaryText, force } = options;
  const toolResultBudgetTokens =
    options.toolResultBudgetTokens ?? HISTORY_TOOL_RESULT_BUDGET_TOKENS_DEFAULT;
  // info 空历史不压缩原样返回
  if (history.length === 0) {
    return { items: history, level: 'none', skipReason: 'no-messages' };
  }
  // info 确定性中段裁剪（无模型第一档，缺省启用）：逐条工具结果文本超阈值即保留头尾，
  // info 不要求整请求超窗；显式 false 关闭，对象配置覆盖阈值档位
  const deterministicConfig: ToolResultPruneConfig | null =
    options.deterministicPrune === false
      ? null
      : typeof options.deterministicPrune === 'object'
        ? options.deterministicPrune
        : {};
  // info 压缩预算预扫：历史条目只分词一次，各阶段按变更条目增量复算
  const budget = createCompactionTokenBudget({
    items: history,
    estimateText: (text) => estimateTextTokens(text),
    imageTokens: IMAGE_LOW_DETAIL_TOKENS,
    imageTokenTarget: options.imageTokenTarget,
  });
  // info 非消息前缀（system prompt + 工具定义）估算：由预扫前缀累计一次推导，
  // 供全部锚定判定与压缩后残余守卫共用——「system 主导」会话缺失该值时，
  // 清锚后的残余回退纯本地口径会低估至接近零，进度守卫失效导致每轮重复压缩
  const prefixTokens = budget.prefixTokens();
  // info 压缩区间起点（token 预算保留尾部 + 前移到 user 消息边界）——跨轮预算与 L1 共用切点
  const keepStart = budget.retainStart(recentKeep, tokenLimit);
  // info 常规单轮工具结果预算：超长结果正文裁剪（无变化保持原引用，满足"原样"语义）
  // info 确定性中段裁剪已在预算裁剪前统一执行，预算裁剪不再重复执行确定性裁剪
  let base = history;
  const deterministicPrune = deterministicConfig
    ? applyDeterministicToolResultPrune(base, deterministicConfig)
    : { items: history, changed: false, prunedResultCount: 0 };
  if (deterministicPrune.changed) {
    base = deterministicPrune.items;
  }
  const deterministicPruned = base !== history;
  for (let i = 0; i < base.length; i += 1) {
    const h = base[i];
    if (h.role !== 'assistant') {
      continue;
    }
    const trimmed = applyTurnToolResultBudget(h.content, undefined, {
      deterministicPrune: false,
    });
    if (trimmed !== h.content) {
      if (base === history) {
        base = [...base];
      }
      base[i] = { ...h, content: trimmed };
    }
  }
  // info 每轮缓存感知 superseded read 裁剪：只改写尾部小后缀，及时回收重复读取，
  // info 同时避免重写已进入 provider 热缓存的深层前缀（深层旧读取交由压缩统一回收）
  const beforeSupersededPrune = base;
  base = applySupersededReadPruningCacheAware(base);
  const supersededPruned = base !== beforeSupersededPrune;
  // info 跨轮工具结果总预算：仅在本轮确实超限（或强制压缩）时执行；
  // info 与轮末/超限剪枝语义一致，避免未超限时为少量 body 改写前缀缓存
  const anchoredBeforeBudget = budget.anchoredTokens(prefixTokens);
  const overLimit = anchoredBeforeBudget > tokenLimit;
  const globalBudget =
    overLimit || force
      ? applyHistoryToolResultBudget(
          base,
          keepStart,
          toolResultBudgetTokens,
          false,
          force ? 0 : MIN_PRUNE_SAVINGS_TOKENS,
        )
      : { items: base, changed: false, trimmedResultCount: 0, freedTokens: 0 };
  base = globalBudget.items;
  budget.reconcile(base);
  // info 未超限（非 force）：常规预算 + 跨轮预算 + 尾部 superseded 裁剪即为终点
  // info 发生过任一体量裁剪时标记 budget 级别，供外层观测与持久化判断
  // info 判定口径与计量条/外层门禁同口径（usage 锚定 + 非消息前缀）：本地估算不含 system prompt
  // 与工具定义，锚定超限而本地未超限时若在此早退，压缩将永远不执行（每轮全量重发滚雪球）
  const budgetLevelChanged = deterministicPruned || globalBudget.changed || supersededPruned;
  if (!force && budget.anchoredTokens(prefixTokens) <= tokenLimit) {
    return {
      items: base,
      level: budgetLevelChanged ? 'budget' : 'none',
      nonMessagePrefixTokens: prefixTokens,
      // info budgetTrimStart 只 degrade 一次到调用方，供其判断压缩锁定是否解除（keepStart>0 才有意义）
      ...(globalBudget.changed && keepStart > 0 ? { budgetTrimStart: keepStart } : {}),
      ...(budgetLevelChanged
        ? { progress: evaluateCompactionProgress(base, tokenLimit, prefixTokens) }
        : {}),
    };
  }
  // info 压缩已触发：superseded read 裁剪作为 budget 级补充步骤（同路径旧读替换占位；
  // info 不单独触发——未压缩请求不执行，避免额外破坏 prompt cache 前缀）
  base = applySupersededReadPruning(base);
  // info 补充裁剪后达标（非 force）：budget 级即为终点（省去 L1 收紧）
  budget.reconcile(base);
  if (!force && budget.anchoredTokens(prefixTokens) <= tokenLimit) {
    return {
      items: base,
      level: 'budget',
      nonMessagePrefixTokens: prefixTokens,
      ...(keepStart > 0 ? { budgetTrimStart: keepStart } : {}),
      progress: evaluateCompactionProgress(base, tokenLimit, prefixTokens),
    };
  }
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
      const trimmed = applyTurnToolResultBudget(h.content, budgetChars, {
        deterministicPrune: false,
      });
      if (trimmed !== h.content) {
        next[i] = { ...h, content: trimmed };
        roundChanged = true;
      }
    }
      if (roundChanged) {
        tightened = next;
        budget.reconcile(tightened);
        // info 收紧后达标（非 force）：L1 即为终点
        if (!force && budget.anchoredTokens(prefixTokens) <= tokenLimit) {
          return {
            items: tightened,
            level: 'budget',
            nonMessagePrefixTokens: prefixTokens,
            ...(keepStart > 0 ? { budgetTrimStart: keepStart } : {}),
            progress: evaluateCompactionProgress(tightened, tokenLimit, prefixTokens),
          };
        }
      }
  }
  // info keepStart=0：全部历史都在保留预算内，无可压缩丢条，返回预算裁剪结果（不产生 summary/fallback）
  if (keepStart <= 0) {
    return {
      items: tightened,
      level: deterministicPruned || globalBudget.changed ? 'budget' : 'none',
      nonMessagePrefixTokens: prefixTokens,
      skipReason: 'no-compactable-range',
    };
  }
  // info 深度工具结果折叠（丢条前的最后一道防线）：
  // info 两道裁剪都有上限——跨轮预算仅占有效窗口 15%，L1 收紧只降单轮预算上限；
  // info 两者用尽仍超限时只能靠 L2 摘要丢弃整个消息区间，用户滚动即看不到那段历史。
  // info 此处不限总量，把压缩区内所有净收益为正的工具结果全部折叠为短占位：
  // info 工具结果正文是 token 大头，折叠后通常即可达标，从而保住全部消息条目。
  const deepTrim = applyHistoryToolResultBudget(
    tightened,
    keepStart,
    toolResultBudgetTokens,
    true,
  );
  if (deepTrim.changed) {
    tightened = deepTrim.items;
    budget.reconcile(tightened);
    // info 深度折叠后达标（非 force）：budget 级即为终点，历史全保留
    if (!force && budget.anchoredTokens(prefixTokens) <= tokenLimit) {
      return {
        items: tightened,
        level: 'budget',
        nonMessagePrefixTokens: prefixTokens,
        ...(keepStart > 0 ? { budgetTrimStart: keepStart } : {}),
        progress: evaluateCompactionProgress(tightened, tokenLimit, prefixTokens),
      };
    }
  }
  // info L2 summary：摘要文本非空时压缩区间替换为单条 user 摘要消息（保留区间原文不动）
  const summary = typeof summaryText === 'string' ? summaryText.trim() : '';
  // info 摘要缺失（生成失败/未生成）时先做机械丢弃：普通 shake 保护最近窗口，
  // info 仍不足则救援 shake（不保护最近窗口），避免直接走丢条 fallback 或重复调用摘要模型
  if (!summary) {
    const autoShake = shakeHistoryForModelSend(tightened, {
      protectTokens: SHAKE_PROTECT_RECENT_TOKENS,
      minSavingsTokens: SHAKE_MIN_SAVINGS_TOKENS,
    });
    if (autoShake.changed) {
      tightened = autoShake.items;
      budget.reconcile(tightened);
      if (!force && budget.anchoredTokens(prefixTokens) <= tokenLimit) {
        return {
          items: tightened,
          level: 'budget',
          nonMessagePrefixTokens: prefixTokens,
          ...(keepStart > 0 ? { budgetTrimStart: keepStart } : {}),
          progress: evaluateCompactionProgress(tightened, tokenLimit, prefixTokens),
        };
      }
    }
    const rescueShake = shakeHistoryForModelSend(tightened, {
      protectTokens: RESCUE_SHAKE_PROTECT_TOKENS,
      minSavingsTokens: 0,
    });
    if (rescueShake.changed) {
      tightened = rescueShake.items;
      budget.reconcile(tightened);
      if (!force && budget.anchoredTokens(prefixTokens) <= tokenLimit) {
        return {
          items: tightened,
          level: 'budget',
          nonMessagePrefixTokens: prefixTokens,
          ...(keepStart > 0 ? { budgetTrimStart: keepStart } : {}),
          progress: evaluateCompactionProgress(tightened, tokenLimit, prefixTokens),
        };
      }
    }
  }
  if (summary) {
    // info 回注模板附带「必须基于已有工作继续、禁止重复已有工作」两条硬约束，
    // info 否则压缩后的 agent 容易把摘要当参考资料，把已完成的工作重做一遍
    const summaryItem: CompactHistoryItem = {
      role: 'user',
      content: buildSummaryContextMessage(summary),
    };
    // info 历史已被摘要重写：保留区旧锚失效，清除防下轮锚定虚高反复压缩；
    // info progress 与 items 共用同一清屏后数组，守卫结论与实际发送内容一致
    const summaryItems = stripStaleUsageAnchors([summaryItem, ...tightened.slice(keepStart)]);
    return {
      items: summaryItems,
      level: 'summary',
      summarizedUpTo: keepStart,
      retainedFrom: keepStart,
      nonMessagePrefixTokens: prefixTokens,
      progress: evaluateCompactionProgress(summaryItems, tokenLimit, prefixTokens),
    };
  }
  // info L3 fallback：丢最旧直到 token 达标（不越过保留区间），注入压缩标记说明
  // info remaining 初始值 = 本地历史 + 非消息前缀（真实残余口径，与触发判定同口径）；
  // 逐条扣减用本地单条估算——prefix 部分不受丢条影响，天然留底（保守少丢）
  let compactCount = 0;
  let remaining = budget.totalTokens() + prefixTokens;
  for (let i = 0; i < keepStart; i += 1) {
    // info 单条扣减复用预扫 token 表（与主估算同口径，避免重复全量分词）
    remaining -= budget.tokensOf(i);
    compactCount += 1;
    // info 移除到预算内即停
    if (remaining <= tokenLimit) {
      break;
    }
  }
  // info 保留窗口必须以 user 消息开头（与 computeRetainStart 的 user 边界不变量一致）：
  // 逐条扣减只按 token 停，可能停在 assistant 上（如 compactCount 落在某轮 assistant 内），
  // 那样请求会以 assistant 轮次开头而被模型服务拒绝；此处回退到被丢弃区间内最近的 user 边界。
  // info 下界取 1：找不到内部 user 边界时保持扣减结果（宁可略微超限，也不整体不丢）
  for (let j = compactCount - 1; j > 0; j -= 1) {
    if (tightened[j].role === 'user') {
      compactCount = j;
      break;
    }
  }
  const dropped = tightened.slice(0, compactCount);
  const droppedChars = dropped.reduce((acc, h) => acc + h.content.length, 0);
  const markerContent =
    `[CONTEXT COMPACTION] 更早的 ${compactCount} 条历史消息（约 ${droppedChars} 字符）已按上下文预算压缩省略；` +
    '关键结论已在后续对话中体现，如需引用请向用户确认。';
  const marker: CompactHistoryItem = {
    role: 'user',
    content: markerContent,
  };
  // info 历史已被丢条重写：保留区旧锚失效，清除防下轮锚定虚高反复压缩；
  // info progress 与 items 共用同一清屏后数组，守卫结论与实际发送内容一致
  const fallbackItems = stripStaleUsageAnchors([marker, ...tightened.slice(compactCount)]);
  return {
    items: fallbackItems,
    level: 'fallback',
    retainedFrom: compactCount,
    droppedMarker: markerContent,
    nonMessagePrefixTokens: prefixTokens,
    progress: evaluateCompactionProgress(fallbackItems, tokenLimit, prefixTokens),
  };
}

/**
 * 压缩重写后清除保留区消息上的旧 usage 锚：
 * 锚描述的是「被摘要/丢条重写前的旧前缀」provider 计量，重写后已失效——
 * 若保留，下一轮锚定估算 = 旧锚（大）+ 重写后历史（小）仍会虚高超限，
 * 再次触发压缩形成循环，且每轮重写破坏前缀缓存（命中率骤降、全价重算）。
 */
function stripStaleUsageAnchors(items: CompactHistoryItem[]): CompactHistoryItem[] {
  return items.map((h) => (h.usage ? { ...h, usage: undefined } : h));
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

/** 跨轮摘要缓存（compactState 持久化形状；lastSummary 缺失按无缓存处理自然迁移） */
export interface SummaryCache {
  /** 摘要覆盖的消息数基线 */
  summarizedUpTo: number;
  /** 缓存的摘要文本 */
  lastSummary?: string;
  /** 摘要生成时间戳 */
  lastSummaryAt?: number;
  /** snapcompact 归档持久化载荷（重启恢复数据源；缺省按无归档处理） */
  snapcompact?: SnapcompactPersistPayload;
}

/** snapcompact 归档持久化载荷（compactState 快照内的可选字段；全字段必填，整体通过校验才保留） */
export interface SnapcompactPersistPayload {
  /** 归档摘要文本（恢复时须与 compactState.lastSummary 全等，不一致即失效） */
  summary: string;
  /** 归档保留载荷（下次压缩继续累积） */
  preserveData: Record<string, unknown>;
  /** 图片 token 估算 */
  estimatedImageTokens: number;
}

/** snapcompact 归档持久化载荷体积上限（字节）；超限不入快照，保持进程内行为 */
export const SNAPCOMPACT_PERSIST_MAX_BYTES = 2 * 1024 * 1024;

/** compactState 快照条目（基线字段全可选 + 可选 snapcompact 归档载荷；旧形状零漂移） */
export interface CompactStatePersistEntry {
  /** 摘要覆盖的消息数基线（可选；快照可能仅存归档载荷） */
  summarizedUpTo?: number;
  /** 缓存的摘要文本 */
  lastSummary?: string;
  /** 摘要生成时间戳 */
  lastSummaryAt?: number;
  /** snapcompact 归档持久化载荷（可选；缺失按无归档处理） */
  snapcompact?: SnapcompactPersistPayload;
}

/**
 * 构造 snapcompact 归档持久化载荷（写入侧纯函数；无载荷或摘要缺失返回空结果，超限返回丢弃标记）。
 * @param preserveData 归档保留载荷
 * @param summary 归档摘要文本（缺省回退到生效摘要文本）
 * @param estimatedImageTokens 图片 token 估算
 * @param lastSummary 当前生效摘要文本（summary 回退源）
 * @returns payload 为可落盘载荷；dropped 标记体积超限
 */
export function buildSnapcompactPersistPayload(
  preserveData: Record<string, unknown> | undefined,
  summary: string | undefined,
  estimatedImageTokens: number | undefined,
  lastSummary: string | undefined,
): { payload?: SnapcompactPersistPayload; dropped?: boolean } {
  // info 无保留载荷即无归档语义：直接返回空结果
  if (!preserveData || typeof preserveData !== 'object' || Object.keys(preserveData).length === 0) {
    return {};
  }
  // info 摘要文本取归档摘要，缺省回退当前生效摘要（两者均缺失时无法校验一致性，放弃持久化）
  const effectiveSummary = summary ?? lastSummary;
  if (!effectiveSummary) {
    return {};
  }
  const payload: SnapcompactPersistPayload = {
    summary: effectiveSummary,
    preserveData,
    estimatedImageTokens:
      typeof estimatedImageTokens === 'number' && estimatedImageTokens >= 0 ? estimatedImageTokens : 0,
  };
  // info 体积门禁：序列化字节超上限整体丢弃并标记（调用方留痕）
  if (estimateJsonByteLength(payload) > SNAPCOMPACT_PERSIST_MAX_BYTES) {
    return { dropped: true };
  }
  return { payload };
}

/**
 * 快照条目 → 跨轮摘要缓存投影（基线或摘要缺失时返回 undefined，按无缓存语义处理）。
 * @param entry 快照条目
 * @returns SummaryCache 形状（含 snapcompact 载荷透传）；不可投影时 undefined
 */
export function toSummaryCache(
  entry: CompactStatePersistEntry | undefined,
): SummaryCache | undefined {
  if (!entry || entry.summarizedUpTo === undefined || !entry.lastSummary) {
    return undefined;
  }
  return {
    summarizedUpTo: entry.summarizedUpTo,
    lastSummary: entry.lastSummary,
    ...(entry.lastSummaryAt !== undefined ? { lastSummaryAt: entry.lastSummaryAt } : {}),
    ...(entry.snapcompact ? { snapcompact: entry.snapcompact } : {}),
  };
}

/**
 * snapcompact 归档恢复一致性校验（安全失效门）：仅当持久化载荷存在且其摘要
 * 与当前生效摘要全等时才可回填进程内归档；不一致或缺失一律丢弃，防旧帧挂新摘要。
 * @param persisted 快照中的归档载荷
 * @param lastSummary 当前生效摘要文本
 * @returns 可回填的载荷；不可信时 undefined
 */
export function restoreSnapcompactPersisted(
  persisted: SnapcompactPersistPayload | undefined,
  lastSummary: string | undefined,
): SnapcompactPersistPayload | undefined {
  if (!persisted || !lastSummary || persisted.summary !== lastSummary) {
    return undefined;
  }
  return persisted;
}

/** compactState 条目规范化结果（entry 为规范化条目；snapcompactDropped 标记载荷因超限被丢弃） */
export interface NormalizeCompactStateResult {
  /** 规范化后的条目；无有效字段时缺省 */
  entry?: CompactStatePersistEntry;
  /** snapcompact 载荷因体积超限被丢弃（调用方据此记录日志） */
  snapcompactDropped?: boolean;
}

/**
 * 估算值的 JSON 序列化字节长度（UTF-8）。
 * @param value 任意可序列化值
 * @returns 序列化失败时返回 Infinity（视为超限）
 */
function estimateJsonByteLength(value: unknown): number {
  try {
    return Buffer.byteLength(JSON.stringify(value) ?? '', 'utf8');
  } catch {
    return Number.POSITIVE_INFINITY;
  }
}

/**
 * 规范化 compactState 持久化条目（磁盘装载防脏数据；基线字段可选、旧形状零漂移）。
 * snapcompact 载荷按字段逐一校验，字段缺失整体丢弃，体积超限丢弃并标记。
 * @param raw 磁盘读取的原始条目
 * @returns 规范化结果（entry + 超限丢弃标记）
 */
export function normalizeCompactStatePersistEntry(raw: unknown): NormalizeCompactStateResult {
  if (typeof raw !== 'object' || raw === null) {
    return {};
  }
  const record = raw as Record<string, unknown>;
  // info 基线字段校验：非负整数保留
  const summarizedUpTo =
    typeof record.summarizedUpTo === 'number' &&
    Number.isInteger(record.summarizedUpTo) &&
    record.summarizedUpTo >= 0
      ? record.summarizedUpTo
      : undefined;
  // info 摘要文本校验：非空字符串保留
  const lastSummary =
    typeof record.lastSummary === 'string' && record.lastSummary.length > 0
      ? record.lastSummary
      : undefined;
  // info 摘要时间校验：非负数保留
  const lastSummaryAt =
    typeof record.lastSummaryAt === 'number' && record.lastSummaryAt >= 0
      ? record.lastSummaryAt
      : undefined;
  // info snapcompact 载荷校验：字段齐全才候选
  let snapcompact: SnapcompactPersistPayload | undefined;
  let snapcompactDropped = false;
  if (typeof record.snapcompact === 'object' && record.snapcompact !== null) {
    const snapRaw = record.snapcompact as Record<string, unknown>;
    const summary =
      typeof snapRaw.summary === 'string' && snapRaw.summary.length > 0 ? snapRaw.summary : undefined;
    const preserveValid =
      typeof snapRaw.preserveData === 'object' &&
      snapRaw.preserveData !== null &&
      Object.keys(snapRaw.preserveData).length > 0;
    const estimatedImageTokens =
      typeof snapRaw.estimatedImageTokens === 'number' && snapRaw.estimatedImageTokens >= 0
        ? snapRaw.estimatedImageTokens
        : undefined;
    if (summary && preserveValid && estimatedImageTokens !== undefined) {
      // info 体积门禁：序列化字节超上限整体丢弃并标记（不写坏快照）
      if (estimateJsonByteLength(record.snapcompact) <= SNAPCOMPACT_PERSIST_MAX_BYTES) {
        snapcompact = {
          summary,
          preserveData: snapRaw.preserveData as Record<string, unknown>,
          estimatedImageTokens,
        };
      } else {
        snapcompactDropped = true;
      }
    }
  }
  if (summarizedUpTo === undefined && lastSummary === undefined && !snapcompact) {
    return snapcompactDropped ? { snapcompactDropped } : {};
  }
  return {
    entry: {
      ...(summarizedUpTo !== undefined ? { summarizedUpTo } : {}),
      ...(lastSummary !== undefined ? { lastSummary } : {}),
      ...(lastSummaryAt !== undefined ? { lastSummaryAt } : {}),
      ...(snapcompact ? { snapcompact } : {}),
    },
    ...(snapcompactDropped ? { snapcompactDropped } : {}),
  };
}

/**
 * 判定是否需要重新生成摘要：空历史 → 无需（无内容可摘要，禁止对空区间空跑 LLM）；
 * 缓存不存在 → 需要；
 * 缓存之后新增内容的 token 估算 + 缓存摘要本身 ≤ tokenLimit → 复用（false）；
 * 新增内容过多导致"缓存摘要+新增"已超限 → 需要重新生成（true，摘要区间扩到全量）
 */
export function shouldRegenerateSummary(
  cache: SummaryCache | undefined,
  history: Array<{ role: 'user' | 'assistant'; content: string }>,
  tokenLimit: number,
): boolean {
  // info 空历史短路：无内容可摘要，任何缓存/基线状态下都不触发生成
  if (history.length === 0) {
    return false;
  }
  // info 无缓存或缓存缺摘要文本（旧数据无 lastSummary）：必须生成摘要
  if (!cache || !cache.lastSummary) {
    return true;
  }
  // info 基线错位防御：基线指向已不存在的消息（历史被截断/重发后缓存未失效）必须重新生成
  if (cache.summarizedUpTo >= history.length) {
    return true;
  }
  // info 缓存摘要自身 token 估算（与 estimateHistoryTokens 同口径：CJK 加权，防中文摘要被低估 4 倍致重生成过晚）
  const summaryTokens = estimateTextTokens(cache.lastSummary);
  // info 缓存基线之后的新增内容 token 估算
  const newTokens = estimateHistoryTokens(history.slice(cache.summarizedUpTo));
  return summaryTokens + newTokens > tokenLimit;
}

