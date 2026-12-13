import type { EvalApprovalLedger, EvalApprovalRecord } from './evalApprovalCore';
import type {
  EvalApprovalCallback,
  EvalToolAuditRecord,
  EvalToolBridge,
  EvalToolRegistry,
} from './evalToolBridgeTypes';
import type { EvalPreludeBinding } from './evalPreludeHostCore';
import type { EvalToolPolicy } from './evalToolPolicyCore';
import type { EvalResourceOptions, EvalResourceReport, EvalResourceViolation } from './evalResourceCore';
import type { EvalCellRequest, EvalCellResult, EvalOutputLimits } from './evalTypes';
import type { EnvPassthrough } from './pythonEnvPassthroughCore';
import type { EvalTouchKernelOptions } from './evalTouchHookEnv';

// 会话语言
export type EvalSessionLanguage = 'js' | 'python';

// 会话状态
export type EvalSessionStatus = 'ready' | 'disposed';

// Python 会话选项
export interface EvalSessionPythonOptions {
  // 工作目录
  cwd?: string;
  // 注入环境变量
  env?: NodeJS.ProcessEnv;
  // 额外允许继承的环境变量白名单
  envPassthrough?: EnvPassthrough;
  // 写入追踪钩子（可选；缺失时不追踪）
  evalTouch?: EvalTouchKernelOptions;
  // 指定解释器
  pythonPath?: string;
  // 解释器候选顺序
  interpreterCandidates?: string[];
}

// 会话工具选项
export interface EvalSessionToolOptions {
  // 工具注册表
  registry: EvalToolRegistry;
  // 策略判定器，未提供时默认关闭工具
  policy?: EvalToolPolicy;
  // 审批回调
  approval?: EvalApprovalCallback;
  // 审批账本
  ledger?: EvalApprovalLedger;
  // 审批有效期
  approvalTtlMs?: number;
  // 默认单次调用超时
  defaultTimeoutMs?: number;
  // 最大并发工具调用数
  maxConcurrent?: number;
  // 审计记录上限
  maxAuditRecords?: number;
}

// 会话启动选项
export interface EvalSessionOptions {
  // 会话语言
  language: EvalSessionLanguage;
  // 预构建工具桥，优先于 tools
  toolBridge?: EvalToolBridge;
  // 便捷工具配置
  tools?: EvalSessionToolOptions;
  // 前置代码
  prelude?: string;
  // 挂载的 prelude 能力
  preludes?: EvalPreludeBinding[];
  // 用户 prompt 文本：解析 help://eval/<name> 提及开启对应 prelude
  mentionText?: string;
  // 显式指定启用的 prelude 名称（优先于提及解析）
  preludeEnabledNames?: readonly string[];
  // 提及开启 prelude 时的可用性判定
  isPreludeAvailable?: (name: string) => boolean;
  // 单单元格超时
  perCellTimeoutMs?: number;
  // 空闲超时阈值，0 表示关闭
  idleTimeoutMs?: number;
  // 会话总预算
  totalBudgetMs?: number;
  // 输出上限
  outputLimits?: Partial<EvalOutputLimits>;
  // JS 内存上限
  memoryLimitBytes?: number;
  // 资源控制
  resources?: EvalResourceOptions;
  // Python 专属选项
  python?: EvalSessionPythonOptions;
}

// 会话单元格结果
export interface EvalSessionCellResult extends EvalCellResult {
  // 资源违规信息
  resourceError?: EvalResourceViolation;
}

// 集成 Eval 会话
export interface EvalSession {
  // 会话语言
  readonly language: EvalSessionLanguage;
  // 读取当前状态
  status: () => EvalSessionStatus;
  // 执行单元格
  runCell: (request: EvalCellRequest) => Promise<EvalSessionCellResult>;
  // 释放会话
  dispose: () => void;
  // 读取工具审计
  audit: () => EvalToolAuditRecord[];
  // 读取待审批记录
  pendingApprovals: () => EvalApprovalRecord[];
  // 读取资源报告
  resourceReport: () => EvalResourceReport;
}

// 会话底层内核
export interface EvalSessionKernel {
  // 执行单元格
  runCell: (request: EvalCellRequest) => Promise<EvalCellResult>;
  // 释放内核
  dispose: () => void;
}
