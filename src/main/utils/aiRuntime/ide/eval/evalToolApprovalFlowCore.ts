import type { EvalApprovalLedger } from './evalApprovalCore';
import type {
  EvalApprovalCallback,
  EvalToolBridgeErrorCode,
  EvalToolBridgeRequest,
} from './evalToolBridgeTypes';
import type { EvalToolDecision, EvalToolOperation, EvalToolPolicy } from './evalToolPolicyCore';
import { guardEvalTask } from './evalToolRuntimeCore';

// 审批解析结果
export type EvalApprovalResolution =
  | {
      // 是否通过
      ok: true;
      // 最终操作类别
      operation: EvalToolOperation;
      // 审批请求标识
      requestId: string;
    }
  | {
      // 是否通过
      ok: false;
      // 最终操作类别
      operation: EvalToolOperation;
      // 错误代码
      code: EvalToolBridgeErrorCode;
      // 错误文本
      error: string;
      // 审批请求标识
      requestId: string;
    };

// 审批解析参数
export interface EvalApprovalResolutionParams {
  // 原始调用请求
  request: EvalToolBridgeRequest;
  // 工具名称
  tool: string;
  // 策略判定结果
  decision: EvalToolDecision;
  // 目标路径
  path?: string;
  // 命令文本
  command?: string;
  // 策略判定器
  policy: EvalToolPolicy;
  // 审批回调
  approval?: EvalApprovalCallback;
  // 审批账本
  ledger?: EvalApprovalLedger;
  // 当前时间函数
  now: () => number;
  // 调用开始时间
  startedAt: number;
  // 生效的单次调用超时
  timeoutMs: number;
}

// 提取错误文本
function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// 解析审批结果，通过后重新执行策略判定
export async function resolveEvalToolApproval(
  params: EvalApprovalResolutionParams,
): Promise<EvalApprovalResolution> {
  // 审批请求标识
  const requestId = params.request.requestId ?? `approval-${params.tool}-${params.startedAt}`;
  // 初始操作类别
  let operation = params.decision.operation;
  // 是否已获批准
  let granted = false;

  if (params.ledger) {
    const record = params.ledger.consume(requestId);
    if (record?.status === 'approved') {
      granted = true;
    } else if (record?.status === 'denied' || record?.status === 'expired') {
      return {
        ok: false,
        operation,
        code: 'approval-denied',
        error: `审批未通过 (${record.status})`,
        requestId,
      };
    }
  }

  const approval = params.approval;
  if (!granted && approval) {
    const deadlineAt =
      params.timeoutMs > 0 ? params.startedAt + params.timeoutMs : Number.POSITIVE_INFINITY;
    const remainingMs =
      deadlineAt === Number.POSITIVE_INFINITY
        ? Number.POSITIVE_INFINITY
        : Math.max(0, deadlineAt - params.now());
    if (remainingMs === 0) {
      return { ok: false, operation, code: 'timeout', error: '审批等待超时', requestId };
    }
    const approvalTask = Promise.resolve().then(() =>
      approval({
        requestId,
        tool: params.tool,
        operation,
        path: params.path,
        command: params.command,
        reason: params.decision.reason,
      }),
    );
    const outcome = await guardEvalTask(approvalTask, {
      timeoutMs: remainingMs,
      signal: params.request.signal,
    });
    if (outcome.kind === 'timeout') {
      return { ok: false, operation, code: 'timeout', error: '审批等待超时', requestId };
    }
    if (outcome.kind === 'aborted') {
      return { ok: false, operation, code: 'aborted', error: '审批已取消', requestId };
    }
    if (outcome.kind === 'error') {
      return {
        ok: false,
        operation,
        code: 'approval-denied',
        error: errorText(outcome.error),
        requestId,
      };
    }
    granted = outcome.value === true;
    if (!granted) {
      return { ok: false, operation, code: 'approval-denied', error: '审批未通过', requestId };
    }
  }

  if (!granted) {
    return {
      ok: false,
      operation,
      code: 'approval-required',
      error: params.decision.reason,
      requestId,
    };
  }

  const recheck = params.policy.evaluate({
    tool: params.tool,
    operation: params.decision.operation,
    path: params.path,
    command: params.command,
    approved: true,
  });
  operation = recheck.operation;
  if (!recheck.allowed) {
    return {
      ok: false,
      operation,
      code: recheck.code,
      error: recheck.reason,
      requestId,
    };
  }
  return { ok: true, operation, requestId };
}
