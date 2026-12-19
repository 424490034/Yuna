// info 主进程 lsp 工具映射层：omp lspSchema 14 action 契约（枚举/守卫/只读分级/超时解析/worker 转发）
// info 执行体位于 Bun worker 内核（omp LspTool），本模块仅做注册面校验与 RPC 转发

import { z } from 'zod';

import { getIdeToolWorkerClient } from '../../../ai/tools/ide/IdeToolWorkerClient';
import {
  isOperatorWorkspaceDiagnosticsEnabled,
  WORKSPACE_DIAGNOSTICS_DISABLED_TEXT,
} from '../settings/operatorWorkspaceDiagnosticsGate';
import {
  registerLspWrite,
  shouldFlushImmediately,
  takeLspWriteBatch,
} from './lspWriteBatchCore';
import type { UrlToolTier } from './ideUrlRouterTypes';

/** lspSchema 全部 14 action（lsp 工具契约面） */
export const LSP_ACTION_ENUM = [
  'diagnostics',
  'definition',
  'references',
  'hover',
  'symbols',
  'rename',
  'rename_file',
  'code_actions',
  'type_definition',
  'implementation',
  'status',
  'reload',
  'capabilities',
  'request',
] as const;

/** lsp action 类型 */
export type LspAction = (typeof LSP_ACTION_ENUM)[number];

/** 只读 action 集合（审批分级 read；即 LSP_READONLY_ACTIONS 名单） */
export const LSP_ACTIONS_READONLY: ReadonlySet<string> = new Set([
  'diagnostics',
  'definition',
  'type_definition',
  'implementation',
  'references',
  'hover',
  'symbols',
  'status',
  'capabilities',
]);

/** 判定值是否为合法 lsp action */
export function isLspAction(value: unknown): value is LspAction {
  return typeof value === 'string' && (LSP_ACTION_ENUM as readonly string[]).includes(value);
}

/** lsp 工具入参 schema（action/file/line/character/symbol/query/new_name/apply/timeout/payload） */
export const lspToolInputSchema = z.object({
  action: z.enum(LSP_ACTION_ENUM).describe('Language-service operation'),
  file: z
    .string()
    .optional()
    .describe('File path (workspace-relative or absolute; "*" for workspace-wide diagnostics)'),
  line: z.number().optional().describe('1-based line number'),
  character: z.number().optional().describe('1-based column number'),
  symbol: z.string().optional().describe('Symbol name at position (required for project-aware servers)'),
  query: z.string().optional().describe('Query text (workspace symbol search / code action filter / raw request method)'),
  new_name: z.string().optional().describe('New name (rename action)'),
  apply: z.boolean().optional().describe('Apply edits (rename/code_actions); default true'),
  timeout: z.number().optional().describe('Timeout in seconds (5-300)'),
  payload: z
    .string()
    .optional()
    .describe('JSON params for raw request action (JSON-serialized string, e.g. "{\\"textDocument\\":...}")'),
});

/** lsp 工具入参类型（schema 推导） */
export type LspToolInput = z.infer<typeof lspToolInputSchema>;

/** 默认 action 超时（毫秒；与既有工具调用默认一致） */
const DEFAULT_LSP_ACTION_TIMEOUT_MS = 60_000;

/** action 超时下限（毫秒） */
const MIN_LSP_ACTION_TIMEOUT_MS = 5_000;

/** action 超时上限（毫秒） */
const MAX_LSP_ACTION_TIMEOUT_MS = 300_000;

/** 解析 action 超时（秒转毫秒并钳制 5s-300s） */
export function resolveLspActionTimeoutMs(timeout: number | undefined): number {
  if (timeout === undefined || !Number.isFinite(timeout)) {
    return DEFAULT_LSP_ACTION_TIMEOUT_MS;
  }
  const ms = timeout * 1000;
  return Math.min(MAX_LSP_ACTION_TIMEOUT_MS, Math.max(MIN_LSP_ACTION_TIMEOUT_MS, ms));
}

/** 判定 action 是否只读（审批分级用） */
export function isReadonlyLspAction(action: LspAction): boolean {
  return LSP_ACTIONS_READONLY.has(action);
}

/**
 * 解析 lsp 设备写审批档位（xd:// 设备档位管线消费的同步决策）。
 * 只读 action 免审（read）；写类 action 与非法/缺省 action 一律 fail-closed 到 exec，
 * 分流口径与 lsp 执行器内联的写类审批闸一致（isReadonlyLspAction 同口径判定）。
 * @param args 设备写 payload 解析后的参数
 * @returns 审批档位
 */
export function resolveLspDeviceApprovalTier(args: Record<string, unknown>): UrlToolTier {
  const action = args.action;
  return isLspAction(action) && isReadonlyLspAction(action) ? 'read' : 'exec';
}

/** 经 worker call 帧转发 lsp action 到内核执行（omp LspTool 已格式化文本直接透传） */
export async function executeLspAction(params: {
  /** worker 会话键 */
  sessionKey: string;
  /** 工作区根 */
  cwd: string;
  /** lsp 工具入参 */
  input: LspToolInput;
}): Promise<string> {
  // info 工作区诊断安全门：file="*" 会执行项目受控检查器，仅操作者层可开启
  if (
    params.input.action === 'diagnostics' &&
    params.input.file === '*' &&
    !isOperatorWorkspaceDiagnosticsEnabled()
  ) {
    return WORKSPACE_DIAGNOSTICS_DISABLED_TEXT;
  }
  const output = await getIdeToolWorkerClient().call({
    sessionKey: params.sessionKey,
    cwd: params.cwd,
    tool: 'lsp',
    params: params.input,
    timeoutMs: resolveLspActionTimeoutMs(params.input.timeout),
  });
  return toLspActionText(output);
}

/** worker 返回内容转为模型可见文本（omp 工具结果 content 块拼接；已格式化文本直接透传） */
function toLspActionText(output: unknown): string {
  const result = output as { content?: { type: string; text?: string }[] } | null;
  if (!result?.content) {
    return typeof output === 'string' ? output : JSON.stringify(output);
  }
  return result.content
    .map((block) => (block.type === 'text' ? (block.text ?? '') : ''))
    .filter((text) => text.length > 0)
    .join('\n');
}

/** 落盘诊断回注结果（worker lsp-sync 返回形状） */
export interface LspSyncOutcomeLite {
  /** formatOnWrite 生效且内容被格式化改写 */
  formatted?: boolean;
  /** 格式化后的全文（formatted=true 时存在） */
  finalContent?: string;
  /** 诊断结果（开关关闭或延后时为 null） */
  diagnostics: {
    server?: string;
    messages: string[];
    summary: string;
    errored: boolean;
  } | null;
}

/** 写盘/编辑落盘后的内核 LSP 回注（直写同步 + 格式化 + 诊断采集；同轮多写自动聚合到轮末 flush） */
export async function runLspWriteThroughNotice(params: {
  /** 工作区根 */
  cwd: string;
  /** 文件绝对路径 */
  absPath: string;
  /** 落盘后的全文内容 */
  content: string;
  /** 线程 id（写批聚合键） */
  threadId: string;
  /** 会话键（延迟诊断路由） */
  sessionKey: string;
  /** 写入类型（write/edit；决定诊断开关档位） */
  kind: 'write' | 'edit';
  /** 格式化重写回调（formatted=true 时主进程用它重写磁盘；返回重写后的文本用于诊断采集） */
  onFormatted: (finalContent: string) => Promise<string>;
}): Promise<string | null> {
  try {
    // info G4 批量写：登记本写 → 批内仅本文件时立即采集，否则仅直写同步（诊断延到轮末统一 flush）
    registerLspWrite(params.threadId, {
      cwd: params.cwd,
      absPath: params.absPath,
      content: params.content,
      kind: params.kind,
      sessionKey: params.sessionKey,
    });
    const immediate = shouldFlushImmediately(params.threadId, params.absPath);
    const outcome = (await getIdeToolWorkerClient().lspSync(
      params.cwd,
      params.absPath,
      params.content,
      params.sessionKey,
      params.kind,
      immediate,
    )) as LspSyncOutcomeLite | null;
    if (!outcome) {
      return null;
    }
    // info 格式化重写：磁盘与内核内存态均已是格式化内容，二次 sync 触发诊断采集
    if (outcome.formatted && outcome.finalContent && outcome.finalContent !== params.content) {
      await params.onFormatted(outcome.finalContent);
      const second = (await getIdeToolWorkerClient().lspSync(
        params.cwd,
        params.absPath,
        outcome.finalContent,
        params.sessionKey,
        params.kind,
        immediate,
      )) as LspSyncOutcomeLite | null;
      if (!second?.diagnostics || second.diagnostics.errored || second.diagnostics.messages.length === 0) {
        return null;
      }
      return `LSP diagnostics:\n${second.diagnostics.messages.join('\n')}\n${second.diagnostics.summary}`;
    }
    if (immediate) {
      // info 立即采集分支：直写完成即回诊断（原单写语义）
      if (!outcome.diagnostics || outcome.diagnostics.errored || outcome.diagnostics.messages.length === 0) {
        return null;
      }
      return `LSP diagnostics:\n${outcome.diagnostics.messages.join('\n')}\n${outcome.diagnostics.summary}`;
    }
    // info 延迟分支：诊断由轮末 flushLspWriteBatch 统一采集注入
    return null;
  } catch {
    // info 内核不可达/超时：回注静默降级（写盘结果不受影响）
    return null;
  }
}

/** 轮末统一 flush：采集本线程批内全部文件的最终态诊断（批次 flush；返回可注入的诊断文本） */
export async function flushLspWriteBatch(threadId: string): Promise<string | null> {
  const entries = takeLspWriteBatch(threadId);
  if (entries.length === 0) {
    return null;
  }
  const blocks: string[] = [];
  for (const entry of entries) {
    try {
      // info 采集用 sync-only 调用（文件内容已同步过，flush=true 强制走诊断管线；formatOnWrite 已在登记时处理）
      const outcome = (await getIdeToolWorkerClient().lspSync(
        entry.cwd,
        entry.absPath,
        entry.content,
        entry.sessionKey,
        entry.kind,
        true,
      )) as LspSyncOutcomeLite | null;
      if (outcome?.diagnostics && !outcome.diagnostics.errored && outcome.diagnostics.messages.length > 0) {
        blocks.push(`${entry.absPath}\n${outcome.diagnostics.messages.join('\n')}\n${outcome.diagnostics.summary}`);
      }
    } catch {
      /* info 单文件 flush 失败不阻塞其余文件 */
    }
  }
  if (blocks.length === 0) {
    return null;
  }
  return `LSP diagnostics:\n${blocks.join('\n')}`;
}

/** 格式化重写后的保存通知（didSave 扇出）；尽力而为不抛出 */
export async function notifyLspSaved(cwd: string, absPath: string): Promise<void> {
  try {
    await getIdeToolWorkerClient().lspSave(cwd, absPath);
  } catch {
    /* info 保存通知失败静默 */
  }
}
