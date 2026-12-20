/**
 * toolResultShapeCore — 工具结果形态识别与豁免策略纯核心（洋葱圈 Core 层）
 * 职责：依据工具名与结果文本归类形态，并判定结构化结果在预算内是否整读；
 * 节省门与 token 估算见 toolResultSavingsGateCore，探测原语见 toolResultShapeDetectCore。
 */

import {
  BINARY_PROBE_LIMIT,
  JSON_PARSE_MAX_CHARS,
  looksLikeBinarySummary,
  looksLikeDiff,
  looksLikeJson,
  looksLikeSource,
  looksLikeTable,
  looksLikeTestRun,
  samplePrefix,
} from './toolResultShapeDetectCore';

export { JSON_PARSE_MAX_CHARS };
export {
  MIN_SAVED_TOKENS,
  estimateToolResultTokens,
  evaluateSavingsGate,
} from './toolResultSavingsGateCore';
export type { SavingsGateDecision, SavingsGateInput } from './toolResultSavingsGateCore';

/** 工具结果形态 */
export type ToolResultShapeKind =
  | 'diff'
  | 'source'
  | 'test'
  | 'report'
  | 'structured-json'
  | 'structured-table'
  | 'structured-binary'
  | 'search'
  | 'text';

/** 结构化结果形态（JSON/表格/二进制摘要） */
export type StructuredToolResultShapeKind = Extract<
  ToolResultShapeKind,
  'structured-json' | 'structured-table' | 'structured-binary'
>;

/** 形态豁免上限（字符）：不超过该值且属于豁免形态时整读 */
export const EXEMPT_MAX_CHARS = 12_000;

/** 报告类工具名（子代理报告 / 编辑结果整读） */
const REPORT_TOOL_NAMES: ReadonlySet<string> = new Set<string>([
  'task',
  'wait',
  'edit',
  'write',
  'ast_edit',
  'apply_patch',
  'openclawapplypatch',
  'multi_edit',
  'notebook_edit',
]);

/** 检索类工具名（结果按行筛选，≤12k 整读；不进入结构化整形） */
const SEARCH_TOOL_NAMES: ReadonlySet<string> = new Set<string>([
  'grep',
  'rg',
  'find',
  'glob',
  'search',
  'find_files',
  'search_files',
]);

/** 源码读取类工具名 */
const SOURCE_TOOL_NAMES: ReadonlySet<string> = new Set<string>(['read', 'read_file', 'cat', 'view']);

/** 执行类工具名（测试输出判定只在执行工具上生效） */
const COMMAND_TOOL_NAMES: ReadonlySet<string> = new Set<string>([
  'run_command',
  'terminal',
  'bash',
  'shell',
  'exec_command',
]);

/** 可豁免形态集合（检索、diff、源码、测试、报告与结构化结果在预算内整读） */
const EXEMPT_KINDS: ReadonlySet<ToolResultShapeKind> = new Set<ToolResultShapeKind>([
  'diff',
  'source',
  'test',
  'report',
  'search',
  'structured-json',
  'structured-table',
  'structured-binary',
]);

/** 形态策略（exempt 为最终是否整读，exemptEligible 只看形态） */
export interface ToolResultShapePolicy {
  kind: ToolResultShapeKind;
  exemptEligible: boolean;
  exempt: boolean;
  reason: 'exempt-whole' | 'exempt-over-budget' | 'not-exempt';
}

/**
 * 归类工具结果形态。
 * 优先级：报告工具名 > 检索工具名 > diff > 结构化（JSON/二进制/表格）> 测试 > 源码 > 纯文本；
 * 显式工具名先于内容形态，检索工具输出即使形似 diff/JSON 也归为 search，
 * 走检索豁免（≤12k 整读）而非结构化整形。
 */
export function classifyToolResultShape(input: {
  toolName: string;
  resultText: string;
}): ToolResultShapeKind {
  const toolName = input.toolName.trim().toLowerCase();
  const text = input.resultText;
  // info 纯工具名判定先于采样，检索工具结果一律不豁免
  if (REPORT_TOOL_NAMES.has(toolName)) {
    return 'report';
  }
  if (SEARCH_TOOL_NAMES.has(toolName)) {
    return 'search';
  }
  const probe = samplePrefix(text);
  if (looksLikeDiff(probe)) {
    return 'diff';
  }
  if (looksLikeJson(text, probe)) {
    return 'structured-json';
  }
  if (looksLikeBinarySummary(samplePrefix(text, BINARY_PROBE_LIMIT))) {
    return 'structured-binary';
  }
  if (looksLikeTable(probe)) {
    return 'structured-table';
  }
  if (COMMAND_TOOL_NAMES.has(toolName) && looksLikeTestRun(probe)) {
    return 'test';
  }
  if (looksLikeSource(text, SOURCE_TOOL_NAMES.has(toolName))) {
    return 'source';
  }
  return 'text';
}

/** 是否为结构化结果形态（JSON/表格/二进制摘要） */
export function isStructuredToolResultShape(
  kind: ToolResultShapeKind,
): kind is StructuredToolResultShapeKind {
  return kind === 'structured-json' || kind === 'structured-table' || kind === 'structured-binary';
}

/**
 * 解析形态策略：豁免形态在预算内整读；
 * 超预算或非豁免形态交由落盘层按节省门决策。
 */
export function resolveToolResultShapePolicy(input: {
  toolName: string;
  resultText: string;
}): ToolResultShapePolicy {
  const kind = classifyToolResultShape(input);
  const exemptEligible = EXEMPT_KINDS.has(kind);
  const exempt = exemptEligible && input.resultText.length <= EXEMPT_MAX_CHARS;
  const reason = exempt
    ? 'exempt-whole'
    : exemptEligible
      ? 'exempt-over-budget'
      : 'not-exempt';
  return { kind, exemptEligible, exempt, reason };
}
