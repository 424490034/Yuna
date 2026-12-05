import { createEvalApprovalLedger } from './evalApprovalCore';
import type { EvalApprovalLedger } from './evalApprovalCore';
import { createEvalToolBridge } from './evalToolBridgeCore';
import type {
  EvalToolBridge,
  EvalToolBridgeFailure,
  EvalToolBridgeRequest,
} from './evalToolBridgeTypes';
import { createEvalToolPolicy } from './evalToolPolicyCore';
import type { EvalResourceGuard, EvalResourceViolation } from './evalResourceCore';
import type { EvalSessionOptions } from './evalSessionTypes';

// 准备好的会话工具资源
export interface PreparedSessionTools {
  // 工具桥
  bridge: EvalToolBridge | null;
  // 审批账本
  ledger: EvalApprovalLedger | null;
  // 是否由会话创建账本
  ownsLedger: boolean;
}

// 工具桥资源包装参数
export interface EvalBridgeResourceWrapOptions {
  // 原始工具桥
  bridge: EvalToolBridge;
  // 资源控制器
  guard: EvalResourceGuard;
  // 调用被资源限制拦截时记录审计并返回标识
  onBlocked: (request: EvalToolBridgeRequest, violation: EvalResourceViolation) => string;
  // 工具调用活动回调，用于重置空闲计时
  onActivity?: () => void;
}

// 构造工具调用上限失败结果
function buildToolLimitFailure(
  request: EvalToolBridgeRequest,
  violation: EvalResourceViolation,
  auditId: string,
): EvalToolBridgeFailure {
  return {
    ok: false,
    tool: typeof request.tool === 'string' ? request.tool : '',
    operation: request.operation ?? 'execute',
    code: 'call-limit-exceeded',
    error: violation.message,
    durationMs: 0,
    auditId,
  };
}

// 准备会话工具资源，默认策略保持工具关闭
export function prepareSessionTools(options: EvalSessionOptions): PreparedSessionTools {
  if (options.toolBridge) {
    return {
      bridge: options.toolBridge,
      ledger: options.tools?.ledger ?? null,
      ownsLedger: false,
    };
  }
  if (!options.tools) {
    return { bridge: null, ledger: null, ownsLedger: false };
  }
  const ledger = options.tools.ledger ?? createEvalApprovalLedger({
    ttlMs: options.tools.approvalTtlMs,
  });
  const policy = options.tools.policy ?? createEvalToolPolicy();
  const bridge = createEvalToolBridge({
    registry: options.tools.registry,
    policy,
    approval: options.tools.approval,
    ledger,
    defaultTimeoutMs: options.tools.defaultTimeoutMs,
    maxConcurrent: options.tools.maxConcurrent,
    maxAuditRecords: options.tools.maxAuditRecords,
  });
  return { bridge, ledger, ownsLedger: !options.tools.ledger };
}

// 为工具桥增加会话级调用总数限制
export function wrapBridgeForResources(
  options: EvalBridgeResourceWrapOptions,
): EvalToolBridge {
  const { bridge, guard, onBlocked, onActivity } = options;

  // 先记录调用次数再委托原始工具桥
  const call = (request: EvalToolBridgeRequest) => {
    onActivity?.();
    const violation = guard.recordToolCall();
    if (violation) {
      const auditId = onBlocked(request, violation);
      return Promise.resolve(buildToolLimitFailure(request, violation, auditId));
    }
    return bridge.call(request);
  };

  return {
    call,
    auditRecords: bridge.auditRecords,
    clearAudit: bridge.clearAudit,
    dispose: bridge.dispose,
  };
}
