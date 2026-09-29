/**
 * chatContextCore — IDE 内置 agent 上下文治理纯核心（洋葱圈 Core 层）
 * 参考 Yuna toolResultBudget/conversationCompress：
 * 1. 单轮工具结果字符预算（超限的历史结果替换为占位摘要）
 * 2. 跨轮工具结果 token 总预算（压缩区内合计不超过有效窗口 × 15%，从最旧整条替换）
 * 3. 历史消息 token 估算与压缩（从最旧开始替换为系统摘要标记）
 * 4. MCP 工具延迟装配（超阈值剥离 MCP 工具 + tool_search 发现工具骨架）
 * 5. superseded read 裁剪（压缩已触发时同路径旧读结果替换为短占位，与 omp supersede 语义一致）
 */

import {
  isStructuredAssistantMessage,
  parseAgentAssistantPayload,
  budgetToolResults,
  stringifyAgentAssistantPayload,
} from './structuredAssistantCore';
// info 模型家族上下文窗口启发式（与渲染层计量条共用同一口径）
import { heuristicContextWindowTokens } from '../../../../../shared/ai/ideContextWindow';

/** 单轮工具结果预算（字符；0/负数 = 不限制） */
const DEFAULT_TURN_TOOL_RESULT_BUDGET_CHARS = 40_000;

/**
 * 最新工具结果单条硬上限（字符）：定义在 structuredAssistantCore（底层），此处 re-export
 */
export { LAST_TOOL_RESULT_MAX_CHARS } from './structuredAssistantCore';
import { LAST_TOOL_RESULT_MAX_CHARS } from './structuredAssistantCore';

/** 最新结果截断标注（附原长度，指引模型精确重读） */
const TAIL_TRUNCATE_NOTICE = '\n[output truncated — use a narrower query/offset to re-read precisely if needed]';

/** 最新结果尾部截断（含标注总长恒 ≤ maxChars，保证重复压缩幂等与 prompt cache 前缀稳定） */
function tailTruncateResult(_tool: string, body: string, maxChars: number): string {
  return `${body.slice(0, Math.max(0, maxChars - TAIL_TRUNCATE_NOTICE.length))}${TAIL_TRUNCATE_NOTICE}`;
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
  // info 双格式预算：结构化 JSON 消息走 parts 裁剪（与渲染层语义一致），旧文本消息回退 XML 正则区间替换
  const parsed = parseAgentAssistantPayload(assistantContent);
  if (parsed) {
    const budgeted = budgetToolResults(parsed, budgetChars);
    if (budgeted !== parsed) {
      return stringifyAgentAssistantPayload(budgeted);
    }
    return assistantContent;
  }
  const ranges = extractToolResultRanges(assistantContent);
  let totalResultChars = ranges.reduce((acc, r) => acc + r.body.length, 0);
  if (ranges.length === 0) {
    return assistantContent;
  }
  // info 单条硬上限前置：最新结果超限时先尾部截断（旧路径整体替换逻辑按预算继续）
  let base = assistantContent;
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
   * 预算裁剪本身只替换工具结果正文、不丢消息条数，故 retainedFrom 保持缺省；
   * 本字段供调用方在「重度超限、允许预算裁剪落库」时按 [占位消息, ...保留尾部] 重写落库历史。
   */
  budgetTrimStart?: number;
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

/** 预算裁剪落库占位说明（写入落库历史首条消息，标注裁剪区间规模与不可恢复性） */
export function buildBudgetTrimMarker(trimmedCount: number, freedTokens: number): string {
  return (
    `[CONTEXT BUDGET TRIM] 更早的 ${trimmedCount} 条历史消息（约 ${freedTokens} tokens）` +
    '中的工具结果正文已按上下文预算裁剪为占位；这些结果的原文不再保留在会话中，' +
    '如需重新获取请重新读取对应文件或重跑对应命令。'
  );
}

/** L1 收紧裁剪的最小单轮预算（字符；对半收紧到此为止） */
const TURN_TOOL_RESULT_BUDGET_FLOOR_CHARS = 200;

/** 跨轮工具结果总预算比例：压缩区内工具结果合计不得超过有效窗口的该比例（token 口径） */
export const HISTORY_TOOL_RESULT_BUDGET_RATIO = 0.15;

/** 跨轮工具结果总预算缺省值（token；调用方未传有效窗口时的回退，≈ 原 80k 字符的 chars/4 口径） */
export const HISTORY_TOOL_RESULT_BUDGET_TOKENS_DEFAULT = 20_000;

// ─── 压缩触发上限（比例收紧） ───

/** 上下文窗口预留 buffer（token）：压缩预算在窗口基础上再让出的绝对余量 */
const CONTEXT_WINDOW_BUFFER_TOKENS = 13_000;

/** 最小压缩预算下限（token）：极小窗口兜底 */
const MIN_COMPACT_TOKEN_LIMIT = 2_048;

/** 压缩触发比例：历史估算超过有效窗口的该比例即触发压缩（收紧大窗口下历史贴满增长） */
const COMPACTION_TRIGGER_RATIO = 0.6;

/** 有效窗口（token）：上下文窗口扣除摘要输出预留（输出上限封顶 20k），压缩与预算共用同一口径 */
export function computeEffectiveWindowTokens(
  contextWindowTokens: number,
  maxOutputTokens?: number,
): number {
  const summaryReserve = Math.min(Math.max(0, maxOutputTokens ?? 0), 20_000);
  return contextWindowTokens - summaryReserve;
}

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

/**
 * 计算历史压缩触发上限（token）：
 * 有效窗口 = 窗口 − 摘要输出预留（≤20k）；上限 = min(有效窗口 − 13k buffer, 有效窗口 × 60%)，
 * 双重上限防大窗口（如开启"更大上下文"扩到 1M）下历史贴满导致单请求 token 无节制增长
 */
export function computeCompactTokenLimit(
  contextWindowTokens: number,
  maxOutputTokens?: number,
): number {
  const effectiveWindow = computeEffectiveWindowTokens(contextWindowTokens, maxOutputTokens);
  const reserveBuffer =
    effectiveWindow - CONTEXT_WINDOW_BUFFER_TOKENS > MIN_COMPACT_TOKEN_LIMIT
      ? CONTEXT_WINDOW_BUFFER_TOKENS
      : Math.floor(effectiveWindow * 0.1);
  // info 双重上限：窗口−buffer 与 窗口×触发比例 取较小值
  const ratioCap = Math.max(
    MIN_COMPACT_TOKEN_LIMIT,
    Math.floor(effectiveWindow * COMPACTION_TRIGGER_RATIO),
  );
  return Math.max(
    MIN_COMPACT_TOKEN_LIMIT,
    Math.min(Math.floor(effectiveWindow - reserveBuffer), ratioCap),
  );
}

// ─── 跨轮工具结果总预算 ───

/** 跨轮预算裁剪的占位摘要文本前缀 */
const HISTORY_TRIM_PLACEHOLDER = '（早期工具结果已按预算裁剪，';

/** superseded read 裁剪占位文本（逐字节与 omp SUPERSEDED_NOTICE 一致，冻结防前缀字节滚动） */
export const SUPERSEDED_READ_PLACEHOLDER = '[Superseded by a newer read of this file]';

/**
 * 判定工具结果是否已被裁剪为占位（单轮预算英文占位 / 跨轮预算中文占位 / superseded read 占位）
 * 已占位条目不再参与跨轮预算的计量与替换——保证裁剪决策单调收敛，
 * 占位文本冻结后前缀字节严格稳定（防占位文本自身滚动破坏前缀缓存）
 */
function isTrimmedResultBody(body: string): boolean {
  return (
    body.includes(HISTORY_TRIM_PLACEHOLDER) ||
    body.includes('truncated for context budget') ||
    body.includes(SUPERSEDED_READ_PLACEHOLDER)
  );
}

/** 单条消息工具结果引用（跨轮预算的定位与计量单元；tokens 为计量口径，chars 仅用于占位文本回显） */
interface ToolResultRef {
  msgIdx: number;
  partIdx: number;
  tool: string;
  tokens: number;
  chars: number;
}

/**
 * 跨轮工具结果总预算：把 [0, keepStart) 压缩区内的工具结果按从旧到新**整条**替换为占位摘要，
 * 直至合计 token 数 ≤ 总预算（豁免区最近 recentKeep 条不动）。
 * 同输入输出逐字节确定（裁剪决策只取决于历史内容本身），是前缀缓存跨轮稳定的前提。
 * @returns 裁剪后的历史与是否发生替换（落库原文不变，仅影响发往模型副本）
 */
function applyHistoryToolResultBudget(
  history: CompactHistoryItem[],
  keepStart: number,
  totalBudgetTokens: number,
): { items: CompactHistoryItem[]; changed: boolean } {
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
  let excess = total - totalBudgetTokens;
  if (excess <= 0) {
    return { items: history, changed: false };
  }
  // info 从最旧开始标记整条替换（消息内序即时间序），预算回收即停
  const replaceByMsg = new Map<number, Map<number, string>>();
  for (const ref of refs) {
    if (excess <= 0) {
      break;
    }
    let byPart = replaceByMsg.get(ref.msgIdx);
    if (!byPart) {
      byPart = new Map<number, string>();
      replaceByMsg.set(ref.msgIdx, byPart);
    }
    byPart.set(ref.partIdx, `${HISTORY_TRIM_PLACEHOLDER}原内容 ${ref.chars} 字符）`);
    excess -= ref.tokens;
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
  return { items, changed: true };
}

// ─── superseded read 裁剪（与 omp pruneSupersededToolResults 的 supersede 语义一致） ───

/** superseded read 裁剪的候选结果最小长度（字符）：太短替换无收益（与 omp 收益门槛一致） */
const SUPERSEDED_MIN_RESULT_CHARS = 200;

/**
 * read 类工具的 supersede key：归一化路径（反斜杠转正斜杠）。
 * 同一路径无论 offset/limit 分页参数如何，新读覆盖旧读（简化 omp 的选择器前缀语义）；
 * 非 read 工具 / 路径参数缺失 / 内部 scheme（含 ://）返回 undefined 豁免
 */
function readSupersedeKey(name: string, args: Record<string, unknown>): string | undefined {
  // info IDE 内置 read_file（relPath）与 omp 模式 read（path）双工具名兼容
  if (name !== 'read_file' && name !== 'read') {
    return undefined;
  }
  const raw = args.relPath ?? args.path;
  if (typeof raw !== 'string' || raw.length === 0 || raw.includes('://')) {
    return undefined;
  }
  return raw.replace(/\\/g, '/');
}

/** 单条 read 工具结果引用（supersede 计量单元） */
interface SupersededReadRef {
  msgIdx: number;
  partIdx: number;
  key: string;
  chars: number;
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
export function applySupersededReadPruning(history: CompactHistoryItem[]): CompactHistoryItem[] {
  // info 倒序扫描：同 key 首次出现即最新读（永不替换），其后更旧的出现均为裁剪候选
  const newestByKey = new Map<string, SupersededReadRef>();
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
      if (part.type !== 'tool' || !part.success || part.resultStructured !== undefined) {
        continue;
      }
      if (isTrimmedResultBody(part.result) || part.result === SUPERSEDED_READ_PLACEHOLDER) {
        continue;
      }
      const key = readSupersedeKey(part.name, part.args);
      if (key === undefined) {
        continue;
      }
      const ref: SupersededReadRef = { msgIdx: i, partIdx: pi, key, chars: part.result.length };
      refs.push(ref);
      if (!newestByKey.has(key)) {
        newestByKey.set(key, ref);
      }
    }
  }
  // info 收集替换目标：非最新读且结果足够长（短结果替换无收益，最新读永不替换）
  const replaceByMsg = new Map<number, Map<number, string>>();
  for (const ref of refs) {
    if (newestByKey.get(ref.key) === ref || ref.chars <= SUPERSEDED_MIN_RESULT_CHARS) {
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

/** 历史消息摘要渲染默认单消息字符上限 */
const SUMMARY_MESSAGE_MAX_CHARS = 4000;

/** 历史消息摘要渲染默认工具结果片段长度 */
const SUMMARY_TOOL_SNIP_CHARS = 900;

/** 多模态图片 low-detail 下限档 token（渲染层 tile 公式最小档 85+170×1=255 的保守取整） */
const IMAGE_LOW_DETAIL_TOKENS = 256;

/** CJK 表意字符（中日韩文本/扩展A/兼容表意）：约 1 字符 ≈ 1 token，chars/4 低估约 4 倍 */
const CJK_CHAR_PATTERN = /[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff\u3040-\u30ff\uac00-\ud7af]/g;

/** 文本 token 估算（CJK 表意字符 1 token/字，其余 chars/4；历史估算与工具结果预算共用同一口径） */
export function estimateTextTokens(text: string): number {
  const cjkCount = text.match(CJK_CHAR_PATTERN)?.length ?? 0;
  return cjkCount + Math.ceil((text.length - cjkCount) / 4);
}

/**
 * 历史消息 token 估算（CJK 加权混合启发式）：
 * CJK 表意字符按 1 token/字计，其余字符维持 chars/4（纯英文口径与渲染层 contextMeterFormat 一致）；
 * 渲染层 meter 仅做字符级显示粗估，压缩触发判定以本函数为准
 * parts 中 image_ref 按图片 low-detail 下限档逐图固定计入
 */
export function estimateHistoryTokens(
  items: Array<{ role: string; content: string; parts?: unknown[] }>,
): number {
  let textTokens = 0;
  let imageCount = 0;
  for (const h of items) {
    const content = h.content ?? '';
    // info CJK 字符按 1 token/字计，其余字符 chars/4：中文长会话不再因低估 4 倍导致压缩触发过晚
    textTokens += estimateTextTokens(content);
    // info 多模态图片按 low-detail 下限档计入（主进程无尺寸信息，保守估计）
    imageCount +=
      ((h.parts as Array<{ kind?: unknown }> | undefined)?.filter(
        (p) => p && typeof p === 'object' && (p as { kind?: unknown }).kind === 'image_ref',
      ).length ?? 0);
  }
  return textTokens + imageCount * IMAGE_LOW_DETAIL_TOKENS;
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
 * 计算保留尾部的起始索引（基于 token 预算）：
 * 从尾部往前累计最多 recentKeep 条消息的 token，贴近 retainBudget（tokenLimit × 40%）即停，
 * 至少保留 1 条；随后前移到 user 消息边界（保留尾部以用户消息开头，不拦腰截断轮次），
 * 无可用 user 边界时回退 token 起点，最终收敛到 [0, length-1]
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
  const retainBudget = Math.max(1, Math.floor(tokenLimit * 0.4));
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
  },
): CompactResult {
  const { tokenLimit, recentKeep, summaryText, force } = options;
  const toolResultBudgetTokens =
    options.toolResultBudgetTokens ?? HISTORY_TOOL_RESULT_BUDGET_TOKENS_DEFAULT;
  // info 空历史不压缩原样返回
  if (history.length === 0) {
    return { items: history, level: 'none' };
  }
  // info 压缩区间起点（token 预算保留尾部 + 前移到 user 消息边界）——跨轮预算与 L1 共用切点
  const keepStart = computeRetainStart(history, recentKeep, tokenLimit);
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
  // info 跨轮工具结果总预算：压缩区内从最旧结果整条替换为占位（体量控制，先于 tokenLimit 判定执行）
  const globalBudget = applyHistoryToolResultBudget(base, keepStart, toolResultBudgetTokens);
  base = globalBudget.items;
  // info 未超限（非 force）：常规预算 + 跨轮预算处理即为终点（发生过跨轮裁剪时标记 budget 级别）
  if (!force && estimateHistoryTokens(base) <= tokenLimit) {
    return {
      items: base,
      level: globalBudget.changed ? 'budget' : 'none',
      // info budgetTrimStart 随级别一并回传：调用方据此判断压缩区间是否可落库（keepStart>0 才有区间）
      ...(globalBudget.changed && keepStart > 0 ? { budgetTrimStart: keepStart } : {}),
    };
  }
  // info 压缩已触发：superseded read 裁剪作为 budget 级补充步骤（同路径旧读替换占位；
  // info 不单独触发——未压缩请求不执行，避免额外破坏 prompt cache 前缀）
  base = applySupersededReadPruning(base);
  // info 补充裁剪后达标（非 force）：budget 级即为终点（省去 L1 收紧）
  if (!force && estimateHistoryTokens(base) <= tokenLimit) {
    return {
      items: base,
      level: 'budget',
      ...(keepStart > 0 ? { budgetTrimStart: keepStart } : {}),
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
      const trimmed = applyTurnToolResultBudget(h.content, budgetChars);
      if (trimmed !== h.content) {
        next[i] = { ...h, content: trimmed };
        roundChanged = true;
      }
    }
    if (roundChanged) {
      tightened = next;
      // info 收紧后达标（非 force）：L1 即为终点
      if (!force && estimateHistoryTokens(tightened) <= tokenLimit) {
        return {
          items: tightened,
          level: 'budget',
          ...(keepStart > 0 ? { budgetTrimStart: keepStart } : {}),
        };
      }
    }
  }
  // info keepStart=0：全部历史都在保留预算内，无可压缩丢条，返回预算裁剪结果（不产生 summary/fallback）
  if (keepStart <= 0) {
    return { items: tightened, level: globalBudget.changed ? 'budget' : 'none' };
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
      summarizedUpTo: keepStart,
      retainedFrom: keepStart,
    };
  }
  // info L3 fallback：丢最旧直到 token 达标（不越过保留区间），注入压缩标记说明
  let compactCount = 0;
  let remaining = estimateHistoryTokens(tightened);
  for (let i = 0; i < keepStart; i += 1) {
    // info 单条扣减与主估算同口径（CJK 加权，含图片档）——chars/4 行内估算会让中文会话丢消息数量偏少
    remaining -= estimateHistoryTokens([tightened[i]]);
    compactCount += 1;
    // info 移除到预算内即停
    if (remaining <= tokenLimit) {
      break;
    }
  }
  // info 保留窗口必须以 user 消息开头（与 computeRetainStart 的 user 边界不变量一致）：
  // 逐条扣减只按 token 停，可能停在 assistant 上（如 compactCount 落在某轮 assistant 内），
  // 那样请求会以 assistant 轮次开头而被上游拒绝；此处回退到被丢弃区间内最近的 user 边界。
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
  return {
    items: [marker, ...tightened.slice(compactCount)],
    level: 'fallback',
    retainedFrom: compactCount,
    droppedMarker: markerContent,
  };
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

/** MCP 工具名前缀（buildToolName 命名规则：mcp__<serverName>__<toolName>） */
const MCP_TOOL_NAME_PREFIX = 'mcp__';

/** tool_search 发现工具名（延迟装配时注入工具集的固定键） */
const TOOL_SEARCH_NAME = 'tool_search';

/** tool_search 发现工具定义骨架（纯函数零依赖产出；服务层以 aiTool 构造覆盖并注入 execute） */
const TOOL_SEARCH_STUB: Record<string, unknown> = {
  description: '按关键词搜索可用的 MCP 工具（名称/描述匹配），返回工具清单及其参数概要。',
  inputSchema: {
    type: 'object',
    properties: { query: { type: 'string', description: '搜索关键词' } },
    required: ['query'],
  },
};

/** MCP 工具延迟装配结果 */
export interface DeferredMcpToolsResult {
  /** 延迟装配后的工具集（deferred=false 时与输入同引用） */
  tools: Record<string, unknown>;
  /** 是否触发延迟装配（true 时已剥离 MCP 工具并注入 tool_search） */
  deferred: boolean;
}

/**
 * MCP 工具延迟装配（纯函数；不修改输入对象）：
 * mcp__ 前缀工具数超阈值时剥离全部 MCP 工具并注入 tool_search 发现工具骨架，
 * 防多 server 场景每轮请求 schema 爆炸；discovered 名单内的 MCP 工具跨轮保留在初始集直接可用。
 * 【有意偏离】对全部 mcp__ 工具无条件 defer（agentToolPool shouldDefer 恒 true）；
 * IDE 保留「少量 MCP 工具直接内联」以省一次发现往返，阈值由调用方传入，属有意设计（有测试固化）
 */
export function deferredMcpTools(
  tools: Record<string, unknown>,
  options: { threshold: number; discovered?: string[] },
): DeferredMcpToolsResult {
  // info 统计 mcp__ 前缀工具数（仅统计动态 MCP 工具，内置工具不参与计数）
  const mcpNames = Object.keys(tools).filter((k) => k.startsWith(MCP_TOOL_NAME_PREFIX));
  // info 未超阈值：原样返回（deferred=false）
  if (mcpNames.length <= options.threshold) {
    return { tools, deferred: false };
  }
  // info 超阈值：构建剥离副本（discovered 名单内的 MCP 工具保留，其余 MCP 工具与全部内置工具不动）
  const discovered = new Set(options.discovered ?? []);
  const next: Record<string, unknown> = {};
  for (const [name, def] of Object.entries(tools)) {
    if (name.startsWith(MCP_TOOL_NAME_PREFIX) && !discovered.has(name)) {
      continue;
    }
    next[name] = def;
  }
  // info 注入 tool_search 发现工具骨架（execute 由服务层以 aiTool 构造覆盖）
  next[TOOL_SEARCH_NAME] = { ...TOOL_SEARCH_STUB };
  return { tools: next, deferred: true };
}

/** 跨轮摘要缓存（compactState 持久化形状；lastSummary 缺失按无缓存处理自然迁移） */
export interface SummaryCache {
  /** 摘要覆盖的消息数基线 */
  summarizedUpTo: number;
  /** 缓存的摘要文本 */
  lastSummary?: string;
  /** 摘要生成时间戳 */
  lastSummaryAt?: number;
}

/**
 * 判定是否需要重新生成摘要：缓存不存在 → 需要；
 * 缓存之后新增内容的 token 估算 + 缓存摘要本身 ≤ tokenLimit → 复用（false）；
 * 新增内容过多导致"缓存摘要+新增"已超限 → 需要重新生成（true，摘要区间扩到全量）
 */
export function shouldRegenerateSummary(
  cache: SummaryCache | undefined,
  history: Array<{ role: 'user' | 'assistant'; content: string }>,
  tokenLimit: number,
): boolean {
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
