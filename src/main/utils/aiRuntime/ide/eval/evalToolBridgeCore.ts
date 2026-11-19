import type { EvalToolBridge, EvalToolBridgeOptions, EvalToolBridgeRequest } from './evalToolBridgeTypes';
import { resolveEvalToolApproval } from './evalToolApprovalFlowCore';
import { createEvalToolResultRecorder } from './evalToolAuditCore';
import { executeEvalToolHandler } from './evalToolExecutionCore';
import {
  errorText,
  isHandlerDefinition,
  isPlainRecord,
  resolveHandler,
  toRegistryMap,
} from './evalToolRegistryCore';
import { createEvalConcurrencyGate } from './evalToolRuntimeCore';

// 创建 Eval 工具桥
export function createEvalToolBridge(options: EvalToolBridgeOptions): EvalToolBridge {
  // 归一化注册表
  const registry = toRegistryMap(options.registry);
  // 当前时间函数
  const now = options.now ?? Date.now;
  // 结果记录器
  const recorder = createEvalToolResultRecorder({
    now,
    maxAuditRecords: options.maxAuditRecords ?? 1000,
  });
  // 并发闸门
  const gate = createEvalConcurrencyGate(options.maxConcurrent ?? 1);
  // 审计序号
  let auditSequence = 0;
  // 是否已释放
  let disposed = false;

  // 生成审计标识
  const nextAuditId = (): string => {
    if (options.idFactory) {
      return options.idFactory();
    }
    auditSequence += 1;
    return `tool-audit-${auditSequence}`;
  };

  // 执行一次工具调用，所有失败都转换为结构化结果
  const call = async (request: EvalToolBridgeRequest) => {
    const startedAt = now();
    const auditId = nextAuditId();
    const tool = typeof request.tool === 'string' ? request.tool : '';
    const requestId = request.requestId;
    const entry = registry.get(tool);
    const fallbackOperation = request.operation ?? 'execute';

    if (disposed) {
      return recorder.failure({
        tool,
        operation: fallbackOperation,
        code: 'handler-error',
        error: '工具桥已释放',
        startedAt,
        auditId,
        requestId,
      });
    }
    if (!entry) {
      return recorder.failure({
        tool,
        operation: fallbackOperation,
        code: 'unknown-tool',
        error: `未知工具 ${tool}`,
        startedAt,
        auditId,
        requestId,
      });
    }

    const definition = isHandlerDefinition(entry) ? entry : null;
    const operationHint = request.operation ?? definition?.operation;
    const args = request.args ?? {};
    if (!isPlainRecord(args)) {
      return recorder.failure({
        tool,
        operation: operationHint ?? fallbackOperation,
        code: 'invalid-arguments',
        error: '工具参数必须是对象',
        startedAt,
        auditId,
        requestId,
      });
    }
    if (definition?.validate) {
      const verdict = definition.validate(args);
      if (verdict !== true) {
        return recorder.failure({
          tool,
          operation: operationHint ?? fallbackOperation,
          code: 'invalid-arguments',
          error: typeof verdict === 'string' ? verdict : '工具参数校验失败',
          startedAt,
          auditId,
          requestId,
        });
      }
    }

    const path = request.path ?? (typeof args.path === 'string' ? args.path : undefined);
    const command =
      request.command ?? (typeof args.command === 'string' ? args.command : undefined);
    const decision = options.policy.evaluate({ tool, operation: operationHint, path, command });
    let operation = decision.operation;
    let approvalRequestId = requestId;
    const timeoutMs = request.timeoutMs ?? options.defaultTimeoutMs ?? 0;

    if (!decision.allowed) {
      if (decision.code !== 'approval-required') {
        return recorder.failure({
          tool,
          operation,
          code: decision.code,
          error: decision.reason,
          startedAt,
          auditId,
          requestId,
        });
      }
      const resolution = await resolveEvalToolApproval({
        request,
        tool,
        decision,
        path,
        command,
        policy: options.policy,
        approval: options.approval,
        ledger: options.ledger,
        now,
        startedAt,
        timeoutMs,
      });
      operation = resolution.operation;
      approvalRequestId = resolution.requestId;
      if (!resolution.ok) {
        return recorder.failure({
          tool,
          operation,
          code: resolution.code,
          error: resolution.error,
          startedAt,
          auditId,
          requestId: resolution.requestId,
        });
      }
    }

    const deadlineAt = timeoutMs > 0 ? startedAt + timeoutMs : Number.POSITIVE_INFINITY;
    const remainingMs = (): number =>
      deadlineAt === Number.POSITIVE_INFINITY
        ? Number.POSITIVE_INFINITY
        : Math.max(0, deadlineAt - now());

    if (request.signal?.aborted) {
      return recorder.failure({
        tool,
        operation,
        code: 'aborted',
        error: '调用已取消',
        startedAt,
        auditId,
        requestId: approvalRequestId,
      });
    }
    if (timeoutMs > 0 && remainingMs() <= 0) {
      return recorder.failure({
        tool,
        operation,
        code: 'timeout',
        error: '工具调用超时',
        startedAt,
        auditId,
        requestId: approvalRequestId,
      });
    }

    const outcome = await executeEvalToolHandler({
      gate,
      handler: resolveHandler(entry),
      input: { tool, operation, args, path, command, requestId: approvalRequestId },
      timeoutMs: remainingMs,
      signal: request.signal,
    });

    if (outcome.kind === 'timeout') {
      return recorder.failure({
        tool,
        operation,
        code: 'timeout',
        error: '工具调用超时',
        startedAt,
        auditId,
        requestId: approvalRequestId,
      });
    }
    if (outcome.kind === 'aborted') {
      return recorder.failure({
        tool,
        operation,
        code: 'aborted',
        error: '调用已取消',
        startedAt,
        auditId,
        requestId: approvalRequestId,
      });
    }
    if (outcome.kind === 'error') {
      return recorder.failure({
        tool,
        operation,
        code: 'handler-error',
        error: errorText(outcome.error),
        startedAt,
        auditId,
        requestId: approvalRequestId,
      });
    }
    return recorder.success({
      tool,
      operation,
      value: outcome.value,
      startedAt,
      auditId,
      requestId: approvalRequestId,
    });
  };

  // 释放桥资源
  const dispose = (): void => {
    disposed = true;
    recorder.trail.clear();
  };

  return {
    call,
    auditRecords: recorder.trail.records,
    clearAudit: recorder.trail.clear,
    dispose,
  };
}
