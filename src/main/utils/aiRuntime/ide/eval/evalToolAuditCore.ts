import type { EvalToolOperation } from './evalToolPolicyCore';
import type {
  EvalToolAuditRecord,
  EvalToolBridgeErrorCode,
  EvalToolBridgeFailure,
  EvalToolBridgeSuccess,
} from './evalToolBridgeTypes';

// 失败结果输入
export interface EvalToolFailureInput {
  // 工具名称
  tool: string;
  // 操作类别
  operation: EvalToolOperation;
  // 错误代码
  code: EvalToolBridgeErrorCode;
  // 错误文本
  error: string;
  // 调用开始时间
  startedAt: number;
  // 审计标识
  auditId: string;
  // 审批请求标识
  requestId?: string;
}

// 成功结果输入
export interface EvalToolSuccessInput {
  // 工具名称
  tool: string;
  // 操作类别
  operation: EvalToolOperation;
  // 返回值
  value: unknown;
  // 调用开始时间
  startedAt: number;
  // 审计标识
  auditId: string;
  // 审批请求标识
  requestId?: string;
}

// 审计轨迹
export interface EvalToolAuditTrail {
  // 读取审计快照
  records: () => EvalToolAuditRecord[];
  // 清空审计
  clear: () => void;
}

// 结果记录器
export interface EvalToolResultRecorder {
  // 构造失败结果
  failure: (input: EvalToolFailureInput) => EvalToolBridgeFailure;
  // 构造成功结果
  success: (input: EvalToolSuccessInput) => EvalToolBridgeSuccess;
  // 审计轨迹
  trail: EvalToolAuditTrail;
}

// 判断错误代码是否属于拒绝
function isDenialCode(code: EvalToolBridgeErrorCode): boolean {
  return code !== 'allowed' && code !== 'handler-error' && code !== 'timeout' && code !== 'aborted';
}

// 创建结果记录器，统一维护审计轨迹
export function createEvalToolResultRecorder(options: {
  now: () => number;
  maxAuditRecords: number;
}): EvalToolResultRecorder {
  // 审计记录
  const audit: EvalToolAuditRecord[] = [];
  // 审计上限
  const limit = Math.max(1, options.maxAuditRecords);

  // 写入审计记录
  const append = (record: EvalToolAuditRecord): void => {
    audit.push(record);
    if (audit.length > limit) {
      audit.splice(0, audit.length - limit);
    }
  };

  // 构造失败结果并记录审计
  const failure = (input: EvalToolFailureInput): EvalToolBridgeFailure => {
    const durationMs = options.now() - input.startedAt;
    append({
      id: input.auditId,
      tool: input.tool,
      operation: input.operation,
      decision: input.code,
      allowed: false,
      outcome: isDenialCode(input.code) ? 'denied' : 'failure',
      durationMs,
      startedAt: input.startedAt,
      requestId: input.requestId,
      error: input.error,
    });
    return {
      ok: false,
      tool: input.tool,
      operation: input.operation,
      code: input.code,
      error: input.error,
      durationMs,
      auditId: input.auditId,
    };
  };

  // 构造成功结果并记录审计
  const success = (input: EvalToolSuccessInput): EvalToolBridgeSuccess => {
    const durationMs = options.now() - input.startedAt;
    append({
      id: input.auditId,
      tool: input.tool,
      operation: input.operation,
      decision: 'allowed',
      allowed: true,
      outcome: 'success',
      durationMs,
      startedAt: input.startedAt,
      requestId: input.requestId,
    });
    return {
      ok: true,
      tool: input.tool,
      operation: input.operation,
      value: input.value,
      durationMs,
      auditId: input.auditId,
    };
  };

  // 读取审计快照
  const records = (): EvalToolAuditRecord[] => audit.map((record) => ({ ...record }));

  // 清空审计
  const clear = (): void => {
    audit.length = 0;
  };

  return { failure, success, trail: { records, clear } };
}
