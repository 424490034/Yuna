// info 审批共享类型 — F36 工具审批机制的核心类型定义
// info 供主进程 ToolPolicySnapshot / ToolApprovalRegistry / applyApprovalDecisions 共用

// info 权限模式 — 决定整体审批策略
export type PermissionMode = 'default' | 'plan' | 'acceptEdits' | 'bypassPermissions';

// info 工具访问级别 — ToolPolicySnapshot.resolve() 的返回值
export interface ToolAccess {
  // info 审批方式：auto=自动通过, prompt=需用户审批
  approval: 'auto' | 'prompt';
}

// info 工具策略规则 — 定义单个工具或工具组的审批方式
export interface ToolPolicyRule {
  // info 工具名称（支持通配符，如 'web__*'）
  toolName: string;
  // info 审批方式
  approval: 'auto' | 'prompt';
}

// info 审批结果 — 用户审批决策的标准化结构
export interface PermissionResult {
  // info 是否批准
  approved: boolean;
  // info 拒绝原因（approved=false 时填充）
  reason?: string;
  // info 更新后的工具输入（如 AskUserQuestion 的用户答案）
  updatedInput?: Record<string, unknown>;
}

// info 审批决策 — applyApprovalDecisions 的输入
export interface ApprovalDecision {
  // info 审批 ID（与 PendingApproval.approvalId 对应）
  approvalId: string;
  // info 是否批准
  approved: boolean;
  // info 拒绝原因（approved=false 时填充）
  reason?: string;
  // info 更新后的工具输入（如 AskUserQuestion 的用户答案）
  updatedInput?: Record<string, unknown>;
  // info 工具名称（continue-conversation 主动执行工具用，registry 路径注入）
  toolName?: string;
  // info 原始工具入参（审批通过后主动执行工具用）
  toolArgs?: Record<string, unknown>;
}

// info dispatch 决策 — ToolApprovalRegistry.dispatch() 的参数（与 PermissionResult 相同语义）
export type DispatchDecision = PermissionResult;

// info 待审批条目 — ToolApprovalRegistry 中注册的条目
export interface PendingApproval {
  // info 审批唯一 ID
  approvalId: string;
  // info 工具调用 ID（AI SDK toolCallId）
  toolCallId: string;
  // info 归属会话 ID（用于按会话批量中止审批）
  topicId?: string;
  // info 工具名称
  toolName: string;
  // info 原始工具输入参数
  originalInput: Record<string, unknown>;
  // info resolve Promise（dispatch 时调用）
  resolve: (result: PermissionResult) => void;
  // info 超时时间（毫秒），超时后自动拒绝
  timeoutMs?: number;
  // info 注册时间戳
  createdAt: number;
}

// info 审批响应载荷 — IPC 通道 ai:tool-approval:respond 的统一载荷
export interface ToolApprovalRespondPayload {
  // info 审批 ID
  approvalId: string;
  // info 是否批准
  approved: boolean;
  // info 拒绝原因
  reason?: string;
  // info 更新后的工具输入（AskUserQuestion 的用户答案）
  updatedInput?: Record<string, unknown>;
  // info 会话 ID（MCP 路径需要）
  topicId?: string;
  // info 锚点消息 ID（MCP 路径需要）
  anchorId?: string;
  // info 工具名称（registry 路径恢复对话时透传，供 continue-conversation 主动执行工具）
  toolName?: string;
  // info 原始工具入参（registry 路径恢复对话时透传）
  toolArgs?: Record<string, unknown>;
  // info 审批作用域（session=本会话内同类操作免审批；缺省 once 仅本次生效）
  scope?: 'session';
}
