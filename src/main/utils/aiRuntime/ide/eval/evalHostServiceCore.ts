import * as os from 'node:os';
import * as path from 'node:path';

import { createEvalHostApprovalControl } from './evalHostServiceApprovalCore';
import { collectEvalTouchedFiles } from './evalTouchCollector';
import { prepareEvalTouch } from './evalTouchHookEnv';
import type {
  EvalHostApprovalSnapshot,
  EvalHostAuditSnapshot,
  EvalHostRunResult,
  EvalHostService,
  EvalHostServiceOptions,
  EvalHostStatusSnapshot,
} from './evalHostServiceTypes';
import { resolveEvalSettings } from './evalSettingsResolveCore';
import { createEvalSession } from './evalSessionCore';
import type { EvalSession } from './evalSessionCore';
import {
  EvalSettingsDisabledError,
  buildEvalSessionOptionsFromSettings,
  resolveEvalSettingsIdleTimeoutMs,
} from './evalSettingsSessionCore';
import type { EvalSettings } from './evalSettingsCore';
import type { EvalSessionCellResult } from './evalSessionTypes';
import type { EvalToolAuditRecord } from './evalToolBridgeTypes';
import type { EvalCellRequest } from './evalTypes';

export type {
  EvalHostApprovalSnapshot,
  EvalHostAuditSnapshot,
  EvalHostLifecycleState,
  EvalHostRunRequest,
  EvalHostRunResult,
  EvalHostService,
  EvalHostServiceOptions,
  EvalHostSessionStatus,
  EvalHostStatusSnapshot,
} from './evalHostServiceTypes';
export { EvalSettingsDisabledError } from './evalSettingsSessionCore';

// 计算审批等待超时，默认不超过单单元格超时
function resolveApprovalTimeout(
  options: EvalHostServiceOptions,
  settings: EvalSettings,
): number {
  // 显式配置的超时
  const configured = options.approvalTimeoutMs;
  if (typeof configured === 'number' && Number.isFinite(configured)) {
    return Math.max(1, Math.floor(configured));
  }
  return Math.max(1, Math.min(settings.approvalTtlMs, settings.perCellTimeoutMs));
}

// 复制审计记录为宿主快照
function toAuditSnapshot(record: EvalToolAuditRecord): EvalHostAuditSnapshot {
  return { ...record };
}

// 构造宿主运行结果
function toRunResult(
  result: EvalSessionCellResult,
  language: EvalHostRunResult['language'],
): EvalHostRunResult {
  return { ...result, language };
}

// 创建宿主 Eval 服务，持有一个惰性会话与审批账本
export function createEvalHostService(options: EvalHostServiceOptions): EvalHostService {
  // 解析后的设置快照
  const settings = resolveEvalSettings({ stored: options.settings, baseDir: options.baseDir });
  if (!settings.enabled) {
    throw new EvalSettingsDisabledError();
  }
  // 当前时间函数
  const now = options.now ?? Date.now;
  // 审批等待超时
  const approvalTimeoutMs = resolveApprovalTimeout(options, settings);
  // 生效的空闲超时阈值，环境变量优先于设置
  const idleTimeoutMs = resolveEvalSettingsIdleTimeoutMs(settings);
  // 服务创建时间
  const createdAt = now();
  // 审批控制面
  const approvals = createEvalHostApprovalControl({ ttlMs: approvalTimeoutMs, now });
  // 是否已释放
  let disposed = false;
  // 当前运行中的单元格数量
  let running = 0;
  // 宿主级串行队列
  let queue: Promise<void> = Promise.resolve();
  // 当前会话
  let session: EvalSession | null = null;
  // 本会话写入日志文件（未启用追踪时为 null）
  let touchLogFile: string | null = null;

  // 惰性创建并复用唯一会话
  const ensureSession = async (): Promise<EvalSession> => {
    if (disposed) {
      throw new Error('Eval 宿主服务已释放');
    }
    if (session) {
      return session;
    }
    const sessionOptions = buildEvalSessionOptionsFromSettings({
      settings,
      registry: options.registry,
      approval: approvals.request,
      baseDir: options.baseDir,
      prelude: options.prelude,
      preludes: options.preludes,
      python: options.python,
    });
    sessionOptions.idleTimeoutMs = idleTimeoutMs;
    if (sessionOptions.tools) {
      sessionOptions.tools = {
        ...sessionOptions.tools,
        ledger: approvals.lease(),
        defaultTimeoutMs: approvalTimeoutMs,
      };
    }
    // info Python 会话准备写入追踪：钩子落盘 + 日志文件，失败静默不阻断
    touchLogFile = null;
    if (settings.language === 'python' && options.evalTouch?.enabled !== false) {
      try {
        const hookBase = options.evalTouch?.baseDir ?? path.join(os.tmpdir(), 'yuna-eval-touch');
        const logFile = path.join(hookBase, 'logs', `${process.pid}-${Date.now().toString(36)}.jsonl`);
        const touch = prepareEvalTouch(hookBase, logFile);
        sessionOptions.python = { ...(sessionOptions.python ?? {}), evalTouch: touch };
        touchLogFile = logFile;
      } catch {
        // info 追踪准备失败保持本地无追踪，eval 仍可运行
      }
    }
    const created = await createEvalSession(sessionOptions);
    if (disposed) {
      created.dispose();
      throw new Error('Eval 宿主服务已释放');
    }
    session = created;
    return created;
  };

  // 执行一次宿主运行
  const executeRun = async (request: EvalCellRequest): Promise<EvalHostRunResult> => {
    if (disposed) {
      throw new Error('Eval 宿主服务已释放');
    }
    const active = await ensureSession();
    running += 1;
    try {
      return toRunResult(await active.runCell(request), settings.language);
    } finally {
      running = Math.max(0, running - 1);
    }
  };

  // 提交一次运行并保持宿主级串行
  const run = (request: EvalCellRequest): Promise<EvalHostRunResult> => {
    const task = queue.then(() => executeRun(request));
    queue = task.then(
      () => undefined,
      () => undefined,
    );
    return task;
  };

  // 批准待审批记录
  const approve = (requestId: string, reason?: string): EvalHostApprovalSnapshot | null =>
    approvals.approve(requestId, reason);

  // 拒绝待审批记录
  const deny = (requestId: string, reason?: string): EvalHostApprovalSnapshot | null =>
    approvals.deny(requestId, reason);

  // 读取本会话 eval 写入追踪的被改文件（仓库相对路径）
  const touchedFiles = async (): Promise<string[]> => {
    const root = options.baseDir;
    if (!root || !touchLogFile) {
      return [];
    }
    return collectEvalTouchedFiles(root, touchLogFile);
  };

  // 读取待审批记录快照
  const pendingApprovals = (): EvalHostApprovalSnapshot[] => approvals.pending();

  // 读取审计记录快照
  const audit = (): EvalHostAuditSnapshot[] => {
    if (disposed || !session) {
      return [];
    }
    return session.audit().map(toAuditSnapshot);
  };

  // 读取服务状态快照
  const status = (): EvalHostStatusSnapshot => {
    const active = session;
    const report = active?.resourceReport();
    const state = disposed ? 'disposed' : running > 0 ? 'running' : active ? 'ready' : 'idle';
    const sessionStatus = disposed ? 'disposed' : (active?.status() ?? 'idle');
    return {
      state,
      language: settings.language,
      idleTimeoutMs,
      enabled: settings.enabled,
      sessionStatus,
      toolEnabled: Boolean(options.registry) && settings.toolPolicy.enabled,
      pendingApprovalCount: pendingApprovals().length,
      auditCount: audit().length,
      cells: report?.cells ?? 0,
      createdAt,
    };
  };

  // 重置会话与审批账本，保留设置
  const reset = (): void => {
    if (disposed) {
      return;
    }
    const active = session;
    session = null;
    touchLogFile = null;
    active?.dispose();
    approvals.reset();
  };

  // 释放全部资源
  const dispose = (): void => {
    if (disposed) {
      return;
    }
    disposed = true;
    const active = session;
    session = null;
    touchLogFile = null;
    active?.dispose();
    approvals.dispose();
  };

  return { settings, run, approve, deny, pendingApprovals, audit, touchedFiles, status, reset, dispose };
}
