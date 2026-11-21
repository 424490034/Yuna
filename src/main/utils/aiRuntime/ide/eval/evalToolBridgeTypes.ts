import type { EvalToolDecisionCode, EvalToolOperation, EvalToolPolicy } from './evalToolPolicyCore';
import type { EvalApprovalLedger } from './evalApprovalCore';

// Eval 工具处理上下文
export interface EvalToolHandlerContext {
  // 工具名称
  tool: string;
  // 操作类别
  operation: EvalToolOperation;
  // 工具参数
  args: Record<string, unknown>;
  // 目标路径
  path?: string;
  // 命令文本
  command?: string;
  // 调用取消信号
  signal: AbortSignal;
  // 调用请求标识
  requestId?: string;
}

// Eval 工具处理函数
export type EvalToolHandler = (context: EvalToolHandlerContext) => unknown | Promise<unknown>;

// Eval 工具处理定义
export interface EvalToolHandlerDefinition {
  // 覆盖推断的操作类别
  operation?: EvalToolOperation;
  // 参数校验，返回 true 或错误文本
  validate?: (args: Record<string, unknown>) => true | string;
  // 实际处理函数
  run: EvalToolHandler;
}

// Eval 工具注册项
export type EvalToolRegistryEntry = EvalToolHandler | EvalToolHandlerDefinition;

// Eval 工具注册表
export type EvalToolRegistry =
  | ReadonlyMap<string, EvalToolRegistryEntry>
  | Record<string, EvalToolRegistryEntry>;

// Eval 工具桥调用请求
export interface EvalToolBridgeRequest {
  // 工具名称
  tool: string;
  // 操作类别
  operation?: EvalToolOperation;
  // 目标路径
  path?: string;
  // 命令文本
  command?: string;
  // 工具参数
  args?: Record<string, unknown>;
  // 审批请求标识
  requestId?: string;
  // 单次调用超时
  timeoutMs?: number;
  // 调用取消信号
  signal?: AbortSignal;
}

// Eval 工具桥错误代码
export type EvalToolBridgeErrorCode =
  | EvalToolDecisionCode
  | 'unknown-tool'
  | 'invalid-arguments'
  | 'approval-denied'
  | 'handler-error'
  | 'timeout'
  | 'aborted';

// Eval 工具桥成功结果
export interface EvalToolBridgeSuccess {
  ok: true;
  tool: string;
  operation: EvalToolOperation;
  value: unknown;
  durationMs: number;
  auditId: string;
}

// Eval 工具桥失败结果
export interface EvalToolBridgeFailure {
  ok: false;
  tool: string;
  operation: EvalToolOperation;
  code: EvalToolBridgeErrorCode;
  error: string;
  durationMs: number;
  auditId: string;
}

// Eval 工具桥结果
export type EvalToolBridgeResult = EvalToolBridgeSuccess | EvalToolBridgeFailure;

// 审计结果类别
export type EvalToolAuditOutcome = 'success' | 'failure' | 'denied';

// Eval 工具审计记录
export interface EvalToolAuditRecord {
  // 审计标识
  id: string;
  // 工具名称
  tool: string;
  // 操作类别
  operation: EvalToolOperation;
  // 最终判定或错误代码
  decision: EvalToolBridgeErrorCode;
  // 是否被允许
  allowed: boolean;
  // 结果类别
  outcome: EvalToolAuditOutcome;
  // 调用总耗时
  durationMs: number;
  // 调用开始时间
  startedAt: number;
  // 审批请求标识
  requestId?: string;
  // 失败原因
  error?: string;
}

// 审批请求
export interface EvalApprovalRequest {
  // 审批请求标识
  requestId: string;
  // 工具名称
  tool: string;
  // 操作类别
  operation: EvalToolOperation;
  // 目标路径
  path?: string;
  // 命令文本
  command?: string;
  // 需要审批的原因
  reason: string;
}

// 审批回调
export type EvalApprovalCallback = (
  request: EvalApprovalRequest,
) => boolean | Promise<boolean>;

// Eval 工具桥选项
export interface EvalToolBridgeOptions {
  // 工具注册表
  registry: EvalToolRegistry;
  // 策略判定器
  policy: EvalToolPolicy;
  // 审批回调
  approval?: EvalApprovalCallback;
  // 审批账本
  ledger?: EvalApprovalLedger;
  // 默认单次调用超时
  defaultTimeoutMs?: number;
  // 最大并发调用数
  maxConcurrent?: number;
  // 审计记录上限
  maxAuditRecords?: number;
  // 当前时间函数
  now?: () => number;
  // 审计标识生成函数
  idFactory?: () => string;
}

// Eval 工具桥控制面
export interface EvalToolBridge {
  // 执行一次工具调用，永不向单元格抛错
  call: (request: EvalToolBridgeRequest) => Promise<EvalToolBridgeResult>;
  // 读取审计记录快照
  auditRecords: () => EvalToolAuditRecord[];
  // 清空审计记录
  clearAudit: () => void;
  // 释放桥资源
  dispose: () => void;
}
