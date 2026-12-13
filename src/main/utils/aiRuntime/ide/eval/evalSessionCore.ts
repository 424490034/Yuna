import type { EvalApprovalRecord } from './evalApprovalCore';
import { runCellWithIdleWatchdog } from './evalIdleWatchdogCore';
import { resolveEvalIdleTimeoutMs } from './evalLimitsCore';
import { EvalResourceLimitError, createEvalResourceGuard } from './evalResourceCore';
import { buildResourceFailureResult } from './evalResultCore';
import { createEvalToolBridgePythonHandler } from './evalToolBridgePythonCore';
import type { EvalToolAuditRecord, EvalToolBridge } from './evalToolBridgeTypes';
import type { EvalCellRequest } from './evalTypes';
import { createEvalPreludeHost, mergePreludeSources } from './evalPreludeHostCore';
import { createJsKernel } from './jsKernelCore';
import { createPythonKernel } from './pythonRunnerCore';
import type {
  EvalSession,
  EvalSessionCellResult,
  EvalSessionKernel,
  EvalSessionOptions,
} from './evalSessionTypes';
import {
  prepareSessionTools,
  wrapBridgeForResources,
} from './evalSessionToolingCore';
import { buildEvalSessionOptionsFromSettings } from './evalSettingsSessionCore';
import type { EvalSessionFromSettingsOptions } from './evalSettingsSessionCore';

export type {
  EvalSession,
  EvalSessionCellResult,
  EvalSessionLanguage,
  EvalSessionOptions,
  EvalSessionPythonOptions,
  EvalSessionStatus,
  EvalSessionToolOptions,
} from './evalSessionTypes';
export { EvalSettingsDisabledError } from './evalSettingsSessionCore';
export type { EvalSessionFromSettingsOptions } from './evalSettingsSessionCore';

// JS 默认内存上限
const DEFAULT_JS_MEMORY_LIMIT_BYTES = 32 * 1024 * 1024;

// 在 Python 会话中执行一次前置代码
async function runPythonPrelude(kernel: EvalSessionKernel, prelude: string): Promise<void> {
  const result = await kernel.runCell({ code: prelude, filename: '<prelude:session>' });
  if (result.status === 'ok') {
    return;
  }
  const detail = result.error?.text ?? `状态 ${result.status}`;
  throw new Error(`Python 前导代码执行失败: ${detail}`);
}

// 创建集成 Eval 会话
export async function createEvalSession(
  options: EvalSessionOptions,
): Promise<EvalSession> {
  const resources = options.resources ?? {};
  const memoryLimitBytes =
    options.memoryLimitBytes ??
    resources.memoryLimitBytes ??
    (options.language === 'js' ? DEFAULT_JS_MEMORY_LIMIT_BYTES : undefined);
  const guard = createEvalResourceGuard({
    ...resources,
    perCellTimeoutMs: options.perCellTimeoutMs ?? resources.perCellTimeoutMs,
    totalBudgetMs: options.totalBudgetMs ?? resources.totalBudgetMs,
    memoryLimitBytes,
  });
  // 解析后的空闲阈值
  const idleTimeoutMs = resolveEvalIdleTimeoutMs(options.idleTimeoutMs);
  const preludeHost =
    options.preludes && options.preludes.length > 0
      ? createEvalPreludeHost(options.preludes, {
          mentionText: options.mentionText,
          enabledNames: options.preludeEnabledNames,
          isAvailable: options.isPreludeAvailable,
        })
      : undefined;
  const preludeSources = preludeHost
    ? (options.language === 'js'
        ? preludeHost.javascriptSources()
        : preludeHost.pythonSources())
    : [];
  const prelude = preludeHost
    ? mergePreludeSources(options.prelude, preludeSources)
    : options.prelude || undefined;
  const preludeViolation = guard.checkPrelude(prelude);
  if (preludeViolation) {
    throw new EvalResourceLimitError(preludeViolation);
  }

  const prepared = prepareSessionTools(options);
  // 当前单元格的活动心跳，工具调用时重置空闲计时
  let activeHeartbeat: (() => void) | null = null;
  const resourceAudit: EvalToolAuditRecord[] = [];
  let resourceAuditSequence = 0;
  let bridge: EvalToolBridge | null = prepared.bridge;
  if (bridge) {
    bridge = wrapBridgeForResources({
      bridge,
      guard,
      onActivity: () => activeHeartbeat?.(),
      onBlocked: (request, violation) => {
        resourceAuditSequence += 1;
        const auditId = `resource-audit-${resourceAuditSequence}`;
        resourceAudit.push({
          id: auditId,
          tool: typeof request.tool === 'string' ? request.tool : '',
          operation: request.operation ?? 'execute',
          decision: 'call-limit-exceeded',
          allowed: false,
          outcome: 'denied',
          durationMs: 0,
          startedAt: Date.now(),
          requestId: request.requestId,
          error: violation.message,
        });
        return auditId;
      },
    });
  }

  let kernel: EvalSessionKernel | null = null;
  try {
    if (options.language === 'js') {
      kernel = await createJsKernel({
        perCellTimeoutMs: options.perCellTimeoutMs,
        totalBudgetMs: options.totalBudgetMs,
        outputLimits: options.outputLimits,
        memoryLimitBytes,
        prelude,
        preludeHost,
        toolBridge: bridge ?? undefined,
      });
    } else {
      kernel = await createPythonKernel({
        ...(options.python ?? {}),
        perCellTimeoutMs: options.perCellTimeoutMs,
        totalBudgetMs: options.totalBudgetMs,
        outputLimits: options.outputLimits,
        toolHandler: bridge ? createEvalToolBridgePythonHandler(bridge) : undefined,
        preludeHandler: preludeHost
          ? (call) => preludeHost.invoke(call.namespace, call.parameters)
          : undefined,
      });
      if (prelude) {
        await runPythonPrelude(kernel, prelude);
      }
    }
  } catch (error) {
    kernel?.dispose();
    bridge?.dispose();
    if (prepared.ownsLedger) {
      prepared.ledger?.dispose();
    }
    throw error;
  }
  if (!kernel) {
    throw new Error('Eval 内核创建失败');
  }
  const activeKernel = kernel;

  let disposed = false;
  let cellSequence = 0;
  let queue: Promise<void> = Promise.resolve();

  // 执行单个单元格并保持串行顺序
  const executeCell = async (request: EvalCellRequest): Promise<EvalSessionCellResult> => {
    if (disposed) {
      throw new Error('Eval 会话已释放');
    }
    cellSequence += 1;
    const startedAt = Date.now();
    const cellId = request.cellId ?? `${options.language}-cell-${cellSequence}`;
    const violation = guard.beginCell(request.code);
    if (violation) {
      return buildResourceFailureResult({ cellId, startedAt, violation });
    }
    try {
      return await runCellWithIdleWatchdog({
        cellId,
        startedAt,
        idleTimeoutMs,
        signal: request.signal,
        execute: (context) => {
          activeHeartbeat = context.heartbeat;
          return activeKernel.runCell({ ...request, cellId, signal: context.signal });
        },
      });
    } finally {
      activeHeartbeat = null;
      guard.endCell();
    }
  };

  // 将单元格加入串行队列
  const runCell = (request: EvalCellRequest): Promise<EvalSessionCellResult> => {
    if (disposed) {
      return Promise.reject(new Error('Eval 会话已释放'));
    }
    const task = queue.then(() => executeCell(request));
    queue = task.then(
      () => undefined,
      () => undefined,
    );
    return task;
  };

  // 释放会话持有的全部资源
  const dispose = (): void => {
    if (disposed) {
      return;
    }
    disposed = true;
    activeKernel.dispose();
    bridge?.dispose();
    if (prepared.ownsLedger) {
      prepared.ledger?.dispose();
    }
  };

  // 合并工具桥审计与资源审计
  const audit = (): EvalToolAuditRecord[] => {
    const records = bridge?.auditRecords() ?? [];
    return [...records, ...resourceAudit].sort(
      (left, right) => left.startedAt - right.startedAt,
    );
  };

  // 读取审批账本中的待审批记录
  const pendingApprovals = (): EvalApprovalRecord[] =>
    prepared.ledger
      ? prepared.ledger.list().filter((record) => record.status === 'pending')
      : [];

  return {
    language: options.language,
    status: () => (disposed ? 'disposed' : 'ready'),
    runCell,
    dispose,
    audit,
    pendingApprovals,
    resourceReport: guard.report,
  };
}

// 从已解析设置创建 Eval 会话
export async function createEvalSessionFromSettings(
  options: EvalSessionFromSettingsOptions,
): Promise<EvalSession> {
  return createEvalSession(buildEvalSessionOptionsFromSettings(options));
}
