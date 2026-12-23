// info debug（DAP）卡片解析工具：action 摘要、分组映射、推送事件与 tool_call 段双来源块构造
// info 全部宽松容错：形态漂移时回退纯文本块，不抛错不缺失

import type { ToolCallSegment } from '../../../utils/agentChatSegments';
import type {
  DebugActionGroup,
  DebugStructuredView,
  DebugViewBlock,
  IdeDebugResultEvent,
} from './types';

/** 会话类 action（launch/attach/terminate/sessions） */
const SESSION_ACTIONS: ReadonlySet<string> = new Set(['launch', 'attach', 'terminate', 'sessions']);

/** 流控类 action（continue/step_over/step_in/step_out/pause） */
const FLOW_ACTIONS: ReadonlySet<string> = new Set(['continue', 'step_over', 'step_in', 'step_out', 'pause']);

/** 断点类 action（全部断点写操作与查询） */
const BREAKPOINT_ACTIONS: ReadonlySet<string> = new Set([
  'set_breakpoint',
  'remove_breakpoint',
  'set_instruction_breakpoint',
  'remove_instruction_breakpoint',
  'data_breakpoint_info',
  'set_data_breakpoint',
  'remove_data_breakpoint',
]);

/** 检查类 action（栈/作用域/变量/反汇编/源/模块） */
const INSPECT_ACTIONS: ReadonlySet<string> = new Set([
  'stack_trace',
  'threads',
  'scopes',
  'variables',
  'disassemble',
  'loaded_sources',
  'modules',
]);

/** 求值类 action */
const EVAL_ACTIONS: ReadonlySet<string> = new Set(['evaluate']);

/** 内存类 action（读写内存） */
const MEMORY_ACTIONS: ReadonlySet<string> = new Set(['read_memory', 'write_memory']);

/** 合法分组集合（推送事件 view.group 校验用） */
const ALL_GROUPS: ReadonlySet<string> = new Set([
  'session',
  'flow',
  'breakpoint',
  'inspect',
  'eval',
  'memory',
  'text',
]);

/** 摘要行最大字符数（超长截断，全文由悬停 title 承担） */
const SUMMARY_MAX_CHARS = 120;

/**
 * 由 action 名推导语义分组（与主进程 debugDetailsView 同映射；未知落 text 兜底组）。
 * @param action 调试 action 名
 */
export function actionGroupOf(action: string): DebugActionGroup {
  if (SESSION_ACTIONS.has(action)) return 'session';
  if (FLOW_ACTIONS.has(action)) return 'flow';
  if (BREAKPOINT_ACTIONS.has(action)) return 'breakpoint';
  if (EVAL_ACTIONS.has(action)) return 'eval';
  if (MEMORY_ACTIONS.has(action)) return 'memory';
  if (INSPECT_ACTIONS.has(action)) return 'inspect';
  return 'text';
}

/** 从参数中取字符串字段（仅非空字符串有效） */
function stringArg(args: Record<string, unknown>, key: string): string | undefined {
  const value = args[key];
  return typeof value === 'string' && value !== '' ? value : undefined;
}

/** 从参数中取数值字段（仅有限数值有效） */
function numberArg(args: Record<string, unknown>, key: string): number | undefined {
  const value = args[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/**
 * 生成 debug 调用单行摘要（action 名 + 关键参数：program/file:line/expression/pid 等）。
 * @param action 调试 action 名
 * @param args 工具调用参数
 */
export function summarizeDebugAction(action: string, args: Record<string, unknown>): string {
  const program = stringArg(args, 'program');
  const adapter = stringArg(args, 'adapter');
  const file = stringArg(args, 'file');
  const line = numberArg(args, 'line');
  const expression = stringArg(args, 'expression');
  const pid = numberArg(args, 'pid');
  const port = numberArg(args, 'port');

  let detail = '';
  if (program) {
    detail = adapter ? `${program} (${adapter})` : program;
  } else if (file && line !== undefined) {
    detail = `${file}:${line}`;
  } else if (file) {
    detail = file;
  } else if (expression) {
    detail = expression;
  } else if (pid !== undefined) {
    detail = `pid:${pid}`;
  } else if (port !== undefined) {
    detail = `port:${port}`;
  }

  const full = detail ? `${action} ${detail}` : action;
  return full.length > SUMMARY_MAX_CHARS ? `${full.slice(0, SUMMARY_MAX_CHARS - 1)}…` : full;
}

/** 判定未知值是否为合法结构化视图（group 需命中合法分组） */
function isStructuredView(value: unknown): value is DebugStructuredView {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.group === 'string' &&
    ALL_GROUPS.has(record.group) &&
    typeof record.action === 'string' &&
    typeof record.ok === 'boolean' &&
    (record.payload === null || typeof record.payload === 'object') &&
    typeof record.fallbackText === 'string'
  );
}

/**
 * 从主进程推送事件提取 debug 块（非法形态返回 null）。
 * @param payload 推送载荷（未知形态）
 * @param idSeed 卡片键种子（调用方提供序号或事件 id）
 */
export function extractDebugViewFromEvent(payload: unknown, idSeed = 'evt'): DebugViewBlock | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const record = payload as Partial<IdeDebugResultEvent>;
  if (record.type !== 'ide_debug_result' || !isStructuredView(record.view)) return null;
  const view = record.view;
  return {
    id: `${idSeed}:${record.action ?? view.action}`,
    kind: view.group,
    action: view.action,
    ok: view.ok,
    summary: view.action,
    payload: view.payload,
    fallbackText: view.fallbackText,
  };
}

/** 判定 tool_call 段结果文本是否可解析为含 details 的对象（宽松 JSON 提取） */
function parseDetailsFromResultText(resultText: string): Record<string, unknown> | null {
  if (resultText.trim() === '' || !resultText.trimStart().startsWith('{')) return null;
  try {
    const parsed: unknown = JSON.parse(resultText);
    if (typeof parsed !== 'object' || parsed === null) return null;
    const record = parsed as Record<string, unknown>;
    if (typeof record.details === 'object' && record.details !== null) {
      return record.details as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

/** details 中渲染层关心的已知键白名单（防未知结构整包渲染） */
const KNOWN_VIEW_KEYS = [
  'snapshot',
  'sessions',
  'threads',
  'stackFrames',
  'scopes',
  'variables',
  'sources',
  'modules',
  'evaluation',
  'breakpoints',
  'functionBreakpoints',
  'instructionBreakpoints',
  'dataBreakpoints',
  'dataBreakpointInfo',
  'disassembly',
  'memoryAddress',
  'memoryData',
  'unreadableBytes',
  'bytesWritten',
  'customBody',
  'state',
  'adapter',
  'timedOut',
  'output',
] as const;

/** 从 details 提取已知键子集（无命中返回 null） */
function pickKnownViewKeys(details: Record<string, unknown>): Record<string, unknown> | null {
  const picked: Record<string, unknown> = {};
  for (const key of KNOWN_VIEW_KEYS) {
    if (key in details) picked[key] = details[key];
  }
  return Object.keys(picked).length > 0 ? picked : null;
}

/**
 * 从 tool_call 段构造 debug 块（ChatMarkdown 分派用；非 debug 工具返回 null）。
 * 结果文本可解析出 details JSON 时走结构化，否则整段文本作 fallback。
 * @param segment 工具调用段
 */
export function buildDebugViewBlockFromToolCall(segment: ToolCallSegment): DebugViewBlock | null {
  if (segment.name !== 'debug') return null;
  const action = typeof segment.args.action === 'string' ? segment.args.action : 'unknown';
  const resultText = typeof segment.result === 'string' ? segment.result : '';
  const details = parseDetailsFromResultText(resultText);
  const payload = details ? pickKnownViewKeys(details) : null;
  return {
    id: segment.name,
    kind: actionGroupOf(action),
    action,
    ok: segment.success !== false,
    summary: summarizeDebugAction(action, segment.args),
    payload,
    fallbackText: payload ? '' : resultText,
  };
}
