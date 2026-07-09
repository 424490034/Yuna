/**
 * 执行审批模块 - 类型定义
 * 参考 OpenClaw exec-approvals 机制
 */

/** 审批决策类型 */
export type ExecApprovalDecision = 'allow-once' | 'allow-always' | 'deny';

/** 审批请求负载 */
export interface ExecApprovalRequestPayload {
  /** 命令文本 */
  command: string;
  /** 命令预览 */
  commandPreview?: string | null;
  /** 工作目录 */
  cwd?: string | null;
  /** 执行主机 */
  host?: string | null;
  /** 安全策略 */
  security?: string | null;
  /** 审批模式 */
  ask?: string | null;
  /** Agent ID */
  agentId?: string | null;
  /** 解析路径 */
  resolvedPath?: string | null;
  /** 会话密钥 */
  sessionKey?: string | null;
}

/** 审批请求（exec 类型） */
export interface ExecApprovalRequest {
  /** 审批唯一 ID */
  id: string;
  /** 请求类型 */
  kind: 'exec' | 'plugin';
  /** 请求负载 */
  request: ExecApprovalRequestPayload;
  /** 插件标题（plugin 类型） */
  pluginTitle?: string;
  /** 插件描述（plugin 类型） */
  pluginDescription?: string | null;
  /** 插件严重级别（plugin 类型） */
  pluginSeverity?: string | null;
  /** 插件 ID（plugin 类型） */
  pluginId?: string | null;
  /** 创建时间戳 (ms) */
  createdAtMs: number;
  /** 过期时间戳 (ms) */
  expiresAtMs: number;
}

/** 审批已解决事件 */
export interface ExecApprovalResolved {
  /** 审批 ID */
  id: string;
  /** 决策结果 */
  decision: ExecApprovalDecision;
  /** 解决者标识 */
  resolvedBy?: string | null;
  /** 解决时间戳 (ms) */
  ts: number;
}

/** 审批事件类型 */
export type ExecApprovalEventType =
  | 'requested'
  | 'resolved'
  | 'expired'
  | 'queue-updated';

/** 审批事件 */
export interface ExecApprovalEvent {
  /** 事件类型 */
  type: ExecApprovalEventType;
  /** 事件负载 */
  payload: ExecApprovalRequest | ExecApprovalResolved | ExecApprovalRequest[];
  /** 时间戳 */
  timestamp: number;
}

/** 审批队列状态快照 */
export interface ExecApprovalQueueState {
  /** 待处理队列 */
  pending: ExecApprovalRequest[];
  /** 队列版本号（用于乐观更新） */
  version: number;
}
