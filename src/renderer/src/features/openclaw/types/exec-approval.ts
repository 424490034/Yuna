/**
 * 执行审批 - 渲染进程类型定义
 */
import type { ExecApprovalDecision } from '../../../../../main/utils/openclaw/approval/types';

/** 审批请求（渲染进程使用） */
export interface ExecApprovalRequest {
  /** 审批唯一 ID */
  id: string;
  /** 请求类型 */
  kind: 'exec' | 'plugin';
  /** 命令文本 */
  command: string;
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
  /** 会话密钥 */
  sessionKey?: string | null;
  /** 插件标题（plugin 类型） */
  pluginTitle?: string;
  /** 插件描述（plugin 类型） */
  pluginDescription?: string | null;
  /** 创建时间戳 (ms) */
  createdAtMs: number;
  /** 过期时间戳 (ms) */
  expiresAtMs: number;
}

/** 审批决策类型（渲染进程使用） */
export type ApprovalDecision = ExecApprovalDecision;

/** 审批状态接口 */
export interface ExecApprovalState {
  /** 待处理审批队列 */
  queue: ExecApprovalRequest[];
  /** 是否正在处理决策 */
  isProcessing: boolean;
  /** 错误信息 */
  error: string | null;
  /** 菜单栏弹框是否正在处理（抑制全局弹框显示） */
  suppressDialog: boolean;

  /** 添加审批请求到队列 */
  addRequest: (request: ExecApprovalRequest) => void;
  /** 从队列移除审批请求 */
  removeRequest: (id: string) => void;
  /** 清理过期请求 */
  pruneExpired: () => void;
  /** 处理审批决策 */
  handleDecision: (id: string, decision: ApprovalDecision) => Promise<void>;
  /** 设置处理状态 */
  setProcessing: (isProcessing: boolean) => void;
  /** 设置错误信息 */
  setError: (error: string | null) => void;
  /** 清空队列 */
  clearQueue: () => void;
  /** 设置是否抑制全局弹框（菜单栏弹框优先） */
  setSuppressDialog: (suppress: boolean) => void;
}
