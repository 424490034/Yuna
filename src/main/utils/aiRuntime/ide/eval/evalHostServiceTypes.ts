import type { EvalApprovalStatus } from './evalApprovalCore';
import type { EvalPreludeBinding } from './evalPreludeHostCore';
import type { EvalSessionCellResult, EvalSessionPythonOptions, EvalSessionStatus } from './evalSessionTypes';
import type { EvalSettings, EvalSettingsLanguage } from './evalSettingsCore';
import type { EvalToolAuditRecord, EvalToolRegistry } from './evalToolBridgeTypes';
import type { EvalCellRequest } from './evalTypes';

// 宿主服务生命周期状态
export type EvalHostLifecycleState = 'idle' | 'ready' | 'running' | 'disposed';

// 宿主会话状态
export type EvalHostSessionStatus = EvalSessionStatus | 'idle';

// 宿主服务状态快照
export interface EvalHostStatusSnapshot {
  // 当前生命周期状态
  state: EvalHostLifecycleState;
  // 会话语言
  language: EvalSettingsLanguage;
  // 生效的空闲超时阈值
  idleTimeoutMs: number;
  // 是否启用 Eval
  enabled: boolean;
  // 底层会话状态
  sessionStatus: EvalHostSessionStatus;
  // 工具访问是否开启
  toolEnabled: boolean;
  // 待审批记录数量
  pendingApprovalCount: number;
  // 审计记录数量
  auditCount: number;
  // 已执行单元格数量
  cells: number;
  // 服务创建时间
  createdAt: number;
}

// 宿主运行结果快照
export interface EvalHostRunResult extends EvalSessionCellResult {
  // 会话语言
  language: EvalSettingsLanguage;
}

// 宿主审批快照
export interface EvalHostApprovalSnapshot {
  // 审批请求标识
  requestId: string;
  // 当前状态
  status: EvalApprovalStatus;
  // 工具名称
  tool: string;
  // 申请原因
  reason: string;
  // 创建时间
  createdAt: number;
  // 过期时间
  expiresAt: number;
  // 决策时间
  decidedAt?: number;
  // 决策说明
  decisionReason?: string;
}

// 宿主审计快照
export type EvalHostAuditSnapshot = EvalToolAuditRecord;

// 宿主运行请求
export type EvalHostRunRequest = EvalCellRequest;

// 宿主写入追踪选项
export interface EvalHostTouchOptions {
  // 是否启用（默认启用；准备失败不阻断 eval）
  enabled?: boolean;
  // 钩子与日志根目录（默认系统临时目录）
  baseDir?: string;
}

// 宿主服务创建选项
export interface EvalHostServiceOptions {
  // 已解析的 Eval 设置
  settings: EvalSettings;
  // 工具注册表
  registry?: EvalToolRegistry;
  // 相对路径基准目录
  baseDir?: string;
  // 前置代码
  prelude?: string;
  // 挂载的 prelude 能力
  preludes?: EvalPreludeBinding[];
  // Python 专属选项
  python?: EvalSessionPythonOptions;
  // 审批等待超时
  approvalTimeoutMs?: number;
  // 写入追踪（Python 生效）
  evalTouch?: EvalHostTouchOptions;
  // 当前时间函数
  now?: () => number;
}

// 宿主 Eval 服务接口
export interface EvalHostService {
  // 已解析设置
  readonly settings: EvalSettings;
  // 执行一次单元格
  run: (request: EvalHostRunRequest) => Promise<EvalHostRunResult>;
  // 批准待审批记录
  approve: (requestId: string, reason?: string) => EvalHostApprovalSnapshot | null;
  // 拒绝待审批记录
  deny: (requestId: string, reason?: string) => EvalHostApprovalSnapshot | null;
  // 读取待审批快照
  pendingApprovals: () => EvalHostApprovalSnapshot[];
  // 读取审计快照
  audit: () => EvalHostAuditSnapshot[];
  // 读取本会话 eval 写入追踪的被改文件（仓库相对路径）
  touchedFiles: () => Promise<string[]>;
  // 读取状态快照
  status: () => EvalHostStatusSnapshot;
  // 重置会话与审批账本
  reset: () => void;
  // 释放全部资源
  dispose: () => void;
}
