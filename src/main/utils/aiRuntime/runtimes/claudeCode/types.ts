// info Claude Code 运行时的共享类型定义
// info 包括 SteerHolder、AgentRuntimeUserInput 等类型

// info 用户输入（包含 systemReminder 标记，表示 mid-turn 注入）
export interface AgentRuntimeUserInput {
  // info 用户消息内容
  message: string;
  // info 当此消息在对话轮次中间到达（steer）时为 true
  // info 驱动将其包装为 system-reminder，让模型将其视为重定向而非新提示
  systemReminder?: boolean;
  // info 用户输入部件（可选，用于附件检测）
  // info redirect 路径会检查此字段，若包含非纯文本部件则拒绝 steer 注入
  parts?: UserInputPart[];
}

// info 用户输入部件（多模态消息的组成部分）
// info 共享类型，供 AgentRuntimeUserInput.parts 和 ClaudeCodeRuntimeDriver 共用
export interface UserInputPart {
  // info 部件类型
  type: 'text' | 'image';
  // info 文本内容（type=text 时）
  text?: string;
  // info 图片 MIME 类型（type=image 时）
  mediaType?: string;
  // info 图片 base64 数据（type=image 时）
  base64Data?: string;
  // info 文件路径（type=image 时可选，外部文件路径需通过工具读取）
  filePath?: string;
  // info 第一方文件条目 ID（可选，用于解析实际文件内容）
  fileEntryId?: string;
}

// info Steer 持有者（中轮次转向机制）
// info 允许在运行中的轮次中注入用户消息而不中止当前轮次
export interface SteerHolder {
  // info 挂起的 steer 消息队列
  pending: AgentRuntimeUserInput[];
  // info 当 steer 消息被注入到运行中的轮次时触发的回调
  // info N19: 接收数组形式，一次性传递本次注入的全部消息（对齐参考实现契约）
  onInjected?: (inputs: AgentRuntimeUserInput[]) => void;
  // info 释放资源
  dispose: () => void;
}

// info ============ 模块级 SteerHolder 管理 ============

// info 全局 SteerHolder 存储（sessionId → SteerHolder）
const steerHolderMap = new Map<string, SteerHolder>();

// info 获取或创建指定会话的 SteerHolder
export function getSteerHolder(sessionId: string): SteerHolder {
  let holder = steerHolderMap.get(sessionId);
  if (!holder) {
    holder = {
      pending: [],
      dispose: () => {
        steerHolderMap.delete(sessionId);
      },
    };
    steerHolderMap.set(sessionId, holder);
  }
  return holder;
}

// info 移除指定会话的 SteerHolder
export function removeSteerHolder(sessionId: string): void {
  steerHolderMap.delete(sessionId);
}

// info 获取所有活跃的 SteerHolder 会话 ID 列表
export function getActiveSteerSessionIds(): string[] {
  return Array.from(steerHolderMap.keys());
}

// info 获取全局 SteerHolder Map 的大小
export function getSteerHolderCount(): number {
  return steerHolderMap.size;
}

// info ============ 工具审批相关类型 ============

// info PreToolUse hook 返回值（控制工具是否继续执行）
// info 对齐 Claude Agent SDK 的 PreToolUse hook 输出契约
export interface PreToolUseHookResult {
  continue?: boolean;
  hookSpecificOutput?: {
    hookEventName: string;
    // info 允许/拒绝/转人工审批决策
    permissionDecision?: 'allow' | 'deny' | 'ask';
    permissionDecisionReason?: string;
    // info 注入到工具调用上下文的附加文本（用于 steer 提醒等场景）
    additionalContext?: string;
    // info 替换工具输入字段（用于命令重写等场景，SDK 会以该输入继续执行）
    updatedInput?: Record<string, unknown>;
  };
}

// info PreToolUse hook 函数签名
export type PreToolUseHook = (
  payload: {
    toolName: string;
    toolInput: Record<string, unknown>;
  },
) => Promise<PreToolUseHookResult | undefined> | PreToolUseHookResult | undefined;

// info ============ 连接配置签名相关类型 ============

// info 连接配置事实（用于 rebuild 签名生成和 reconnect 判断）
// info 仅包含需要重建子进程才能生效的字段（cwd/model/systemPrompt/maxTurns/skills/mcp 定义/env）
// info 权限模式等可热更新的字段属于 ToolPolicyFacts，不放在这里
export interface ConnectionConfigFacts {
  // info 工作目录
  cwd: string;
  // info 模型标识
  model: string;
  // info 系统提示词前 100 字符
  systemPromptPrefix: string;
  // info 最大轮次
  maxTurns?: number;
  // info 技能白名单（按字典序排序，保证签名稳定）
  skills?: string[];
  // info MCP 服务器定义事实（影响子进程 spawn，需 rebuild）
  mcpDefinitionFacts?: unknown[];
  // info 环境变量指纹（对 env 键值排序后哈希，标识路由/凭据变化）
  envFingerprint?: string;
  // info 凭证指纹（独立于 env 指纹，仅标识认证身份变化）
  // info key rotation 不影响此指纹（基于 key 集合），增删改 key 才变化
  credentialsFingerprint?: string;
}

// info 连接配置变更检测结果
// info 区分 rebuild 维度变化（需重连）和 live 维度变化（可热更新）
export interface ConnectionConfigChangeResult {
  // info 是否发生变化（rebuild 或 live 任一变化均为 true）
  changed: boolean;
  // info 是否需要重建连接（rebuild 签名变化）
  requiresRebuild: boolean;
  // info live 策略是否变化（permissionMode/disabledTools/mcps 变化）
  livePolicyChanged: boolean;
}

// info 工具策略事实（用于 reconcile 热更新）
export interface ToolPolicyFacts {
  // info 权限模式
  permissionMode: string;
  // info 工具策略规则
  toolPolicyRules?: Array<{
    tool: string;
    approval: 'auto' | 'prompt' | 'block';
    rules?: Record<string, unknown>;
  }>;
  // info 禁用工具列表
  disabledTools?: string[];
  // info MCP 服务器标识列表（用于判断 MCP 配置是否变化）
  // info 与 agentSessionWarmup.ts 中 ToolPolicyFacts.mcps 语义对齐
  mcps?: string[];
}

// info 工具策略快照（用于运行时热更新）
export interface ToolPolicySnapshot {
  // info 权限模式
  permissionMode: string;
  // info 工具策略规则
  rules?: import('../../../ai/tools/_shared/approvalTypes').ToolPolicyRule[];
  // info 禁用工具列表
  disabledTools?: string[];
  // info 快照版本号（递增，用于检测变更）
  version: number;
  // info 快照创建时间戳
  createdAt: number;
}

// info ============ 运行时事件类型 ============

// info 运行时事件类型（扩展 RuntimeEvent）
// info 包含 resume-token（恢复令牌）、turn-complete（轮次完成）、
// info context-usage（上下文使用情况）、supported-commands（支持的命令列表）
export type RuntimeEventType =
  | 'state-change'
  | 'chunk'
  | 'done'
  | 'error'
  | 'steer-boundary'
  | 'steer-undelivered'
  | 'compaction-start'
  | 'compaction-complete'
  | 'compaction-error'
  | 'resume-token'
  | 'turn-complete'
  | 'context-usage'
  | 'supported-commands'
  // info 以下为 dsh 运行时扩展事件（由 DshRuntimeConnection 发出）
  | 'background-tasks'
  | 'background-task-event'
  | 'background-work-state'
  | 'background-flow-chunk'
  | 'api-retry'
  | 'autonomous-turn-state'
  | 'usage'
  | 'tool-approval-request';

// info 扩展的运行时事件（包含 Steer 事件和 Compaction 事件）
export interface RuntimeEventExt {
  type: RuntimeEventType;
  data?: unknown;
}

// info Compaction 锚点数据（记录上下文压缩的详细结果）
export interface CompactionAnchorData {
  // info 触发方式：manual（手动触发）或 auto（自动触发）
  trigger: 'manual' | 'auto';
  // info 压缩完成时间戳
  completedAt: string;
  // info 压缩前的 token 数
  preTokens?: number;
  // info 压缩后的 token 数
  postTokens?: number;
  // info 压缩耗时（毫秒）
  durationMs?: number;
}