// info 审批类型定义 — F36 渲染进程审批共享类型
// info 与主进程 approvalTypes.ts 保持一致

// info 权限模式
export type PermissionMode = 'default' | 'plan' | 'acceptEdits' | 'bypassPermissions';

// info 审批决策
export interface ApprovalDecision {
  approvalId: string;
  approved: boolean;
  reason?: string;
}

// info 工具审批状态常量
export const APPROVAL_REQUESTED = 'approval-requested' as const;
export const APPROVAL_RESPONDED = 'approval-responded' as const;

// info 审批响应载荷（IPC 通道统一载荷）
export interface ToolApprovalRespondPayload {
  approvalId: string;
  approved: boolean;
  reason?: string;
  updatedInput?: Record<string, unknown>;
  topicId?: string;
  anchorId?: string;
}

// info 工具审批请求（Context 层使用）
export interface ToolApprovalRequest {
  // info 审批 ID（与主进程 PendingApproval.approvalId 对应）
  approvalId: string;
  // info 工具调用 ID
  toolCallId: string;
  // info 工具名称
  toolName: string;
  // info 工具参数
  toolArgs: Record<string, unknown>;
}

// info 审批状态
export interface ToolApprovalState {
  // info 是否等待中
  isWaiting: boolean;
  // info 是否执行中
  isExecuting: boolean;
  // info 是否提交中
  isSubmitting: boolean;
  // info 工具输入
  input?: Record<string, unknown>;
}

// info 工具审批匹配（用于 PartsRenderer 识别审批状态）
export interface ToolApprovalMatch {
  part: {
    type: string;
    toolCallId?: string;
    approvalState?: string;
    approvalId?: string;
    [key: string]: unknown;
  };
  state: string;
  toolCallId: string;
  messageId: string;
  approvalId?: string;
  transport?: string;
  input?: unknown;
}
