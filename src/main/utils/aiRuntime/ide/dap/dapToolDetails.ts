/**
 * DAP 工具结果结构化信封
 *
 * 口径：
 * - 工具结果整包为 JSON.stringify({ text, details })：text 为模型可读的逐字表格文本；
 * - details 为渲染层分组渲染的结构化载荷（action/snapshot + 按 action 对应数组字段）；
 * - details 体量单独设上限，超限时保留 action/success/snapshot 并追加截断标记；
 * - 旧历史结果（无 details 键）由渲染层解析器自动走纯文本兜底。
 */

import type { DapSessionSummary } from './dapSessionManager';

/** details 体量上限（字符） */
const DETAILS_MAX_CHARS = 16_384;

/** 会话快照（渲染层分组渲染的轻量摘要） */
export interface DapToolSessionSnapshot {
  /** 会话 id */
  id?: string;
  /** 适配器 id */
  adapter?: string;
  /** 状态 */
  status?: string;
  /** 工作目录 */
  cwd?: string;
  /** 目标程序 */
  program?: string;
  /** 停止原因 */
  stopReason?: string;
  /** 停止帧名 */
  frameName?: string;
  /** 停止源文件 */
  source?: string;
  /** 停止行号 */
  line?: number;
  /** 停止列号 */
  column?: number;
  /** 是否仍需 configurationDone */
  needsConfigurationDone?: boolean;
  /** 适配器退出码 */
  exitCode?: number | null;
  /** 源断点总数 */
  breakpointCount?: number;
  /** 函数断点总数 */
  functionBreakpointCount?: number;
}

/** 结构化 details 信封（键名与渲染层已知键白名单一致） */
export interface DapToolDetails {
  /** 本次调试 action 名 */
  action: string;
  /** 工具是否成功 */
  success: boolean;
  /** 会话摘要 */
  snapshot?: DapToolSessionSnapshot;
  /** 会话列表 */
  sessions?: unknown[];
  /** 线程列表 */
  threads?: unknown[];
  /** 栈帧列表 */
  stackFrames?: unknown[];
  /** 作用域列表 */
  scopes?: unknown[];
  /** 变量列表 */
  variables?: unknown[];
  /** 源文件列表 */
  sources?: unknown[];
  /** 模块列表 */
  modules?: unknown[];
  /** 求值结果 */
  evaluation?: Record<string, unknown>;
  /** 源断点列表 */
  breakpoints?: unknown[];
  /** 函数断点列表 */
  functionBreakpoints?: unknown[];
  /** 指令断点列表 */
  instructionBreakpoints?: unknown[];
  /** 数据断点列表 */
  dataBreakpoints?: unknown[];
  /** 数据断点信息 */
  dataBreakpointInfo?: Record<string, unknown>;
  /** 反汇编指令列表 */
  disassembly?: unknown[];
  /** 内存地址 */
  memoryAddress?: string;
  /** 内存数据（hex/base64） */
  memoryData?: string;
  /** 不可读字节数 */
  unreadableBytes?: number;
  /** 写入字节数 */
  bytesWritten?: number;
  /** 自定义请求响应体 */
  customBody?: unknown;
  /** 会话状态 */
  state?: string;
  /** 是否超时（流控等待停止） */
  timedOut?: boolean;
  /** 适配器输出文本 */
  output?: string;
  /** details 是否被体量截断 */
  truncated?: boolean;
}

/** 从会话摘要提取渲染层快照（逐字段白名单收窄） */
export function buildDapToolSnapshot(summary: DapSessionSummary): DapToolSessionSnapshot {
  return {
    id: summary.id,
    adapter: summary.adapter,
    status: summary.status,
    cwd: summary.cwd,
    program: summary.program,
    ...(summary.stopReason !== undefined ? { stopReason: summary.stopReason } : {}),
    ...(summary.frameName !== undefined ? { frameName: summary.frameName } : {}),
    ...(summary.source !== undefined ? { source: summary.source } : {}),
    ...(summary.line !== undefined ? { line: summary.line } : {}),
    ...(summary.column !== undefined ? { column: summary.column } : {}),
    needsConfigurationDone: summary.needsConfigurationDone,
    exitCode: summary.exitCode,
    breakpointCount: summary.breakpointCount,
    functionBreakpointCount: summary.functionBreakpointCount,
  };
}

/** details 体量超限时保留的核心键 */
function pickCoreDetails(details: DapToolDetails): DapToolDetails {
  return {
    action: details.action,
    success: details.success,
    ...(details.snapshot !== undefined ? { snapshot: details.snapshot } : {}),
    truncated: true,
  };
}

/**
 * 组装结构化工具结果（text 逐字保留 + details 结构化；details 超限截断）。
 * @param text 模型可读纯文本
 * @param details 结构化 details
 */
export function buildDapToolResult(text: string, details: DapToolDetails): string {
  let payload = details;
  let encoded = JSON.stringify(payload);
  if (encoded.length > DETAILS_MAX_CHARS) {
    payload = pickCoreDetails(details);
    encoded = JSON.stringify(payload);
  }
  return JSON.stringify({ text, details: payload });
}

/**
 * 组装错误结果（success 固定 false，text 为模型可读错误说明）。
 * @param action 调试 action 名
 * @param message 错误说明
 */
export function buildDapToolErrorResult(action: string, message: string): string {
  return buildDapToolResult(message, { action, success: false });
}
