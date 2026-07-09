/**
 * Agent 类型定义
 * 包含 Agent 基础信息、配置详情、子智能体配置等
 */

/* Agent 摘要信息 */
export interface AgentSummary {
  id: string;
  name: string;
  isDefault: boolean;
  modelDisplay: string;
  modelRef?: string | null;
  overrideModelRef?: string | null;
  inheritedModel: boolean;
  workspace: string;
  agentDir: string;
  mainSessionKey: string;
  channelTypes: string[];
}

/* Agents 快照 */
export interface AgentsSnapshot {
  agents: AgentSummary[];
  defaultAgentId: string;
  defaultModelRef?: string | null;
  configuredChannelTypes: string[];
  channelOwners: Record<string, string>;
  channelAccountOwners: Record<string, string>;
}

/* 思考级别 */
export type ThinkingLevel =
  | 'off'
  | 'minimal'
  | 'low'
  | 'medium'
  | 'high'
  | 'xhigh'
  | 'adaptive';

/* 推理可见性 */
export type ReasoningVisibility = 'on' | 'off' | 'stream';

/* 身份配置 */
export interface IdentityConfig {
  name?: string;
  theme?: string;
  emoji?: string;
  avatar?: string;
}

/* 子智能体配置 */
export interface SubagentConfig {
  allowAgents?: string[];
  model?: string;
  requireAgentId?: boolean;
  maxConcurrent?: number;
  maxSpawnDepth?: number;
  maxChildrenPerAgent?: number;
  runTimeoutSeconds?: number;
  thinking?: ThinkingLevel;
}

/* 群聊配置 */
export interface GroupChatConfig {
  mentionPatterns?: string[];
  historyLimit?: number;
}

/* 模型配置 */
export interface AgentModelConfig {
  primary?: string;
  fallbacks?: string[];
}

/* 运行时配置 */
export interface AgentRuntimeConfig {
  type: 'embedded' | 'acp';
  acp?: {
    agent?: string;
    backend?: string;
    mode?: 'persistent' | 'oneshot';
    cwd?: string;
  };
}

/* 沙箱配置 */
export interface AgentSandboxConfig {
  enabled?: boolean;
  fsPolicy?: 'none' | 'ro' | 'rw';
}

/* 记忆搜索配置 */
export interface MemorySearchConfig {
  enabled?: boolean;
  topK?: number;
  threshold?: number;
}

/* 人类延迟配置 */
export interface HumanDelayConfig {
  enabled?: boolean;
  minMs?: number;
  maxMs?: number;
}

/* 心跳配置 */
export interface HeartbeatConfig {
  enabled?: boolean;
  intervalSeconds?: number;
  timeoutSeconds?: number;
}

/* 工具配置 */
export interface AgentToolsConfig {
  allow?: string[];
  deny?: string[];
}

/* Agent 完整详情 */
export interface AgentDetail extends AgentSummary {
  identity?: IdentityConfig;
  subagents?: SubagentConfig;
  groupChat?: GroupChatConfig;
  skills?: string[];
  thinkingDefault?: ThinkingLevel;
  reasoningDefault?: ReasoningVisibility;
  fastModeDefault?: boolean;
  verboseDefault?: 'off' | 'on' | 'full';
  runtime?: AgentRuntimeConfig;
  sandbox?: AgentSandboxConfig;
  tools?: AgentToolsConfig;
  memorySearch?: MemorySearchConfig;
  humanDelay?: HumanDelayConfig;
  heartbeat?: HeartbeatConfig;
}

/* 子智能体运行时信息 */
export interface SubagentRuntimeInfo {
  runId: string;
  label?: string;
  task: string;
  status: 'running' | 'completed' | 'failed' | 'timeout';
  parentAgentId: string;
  childAgentId: string;
  childSessionKey: string;
  createdAt: number;
  startedAt?: number;
  completedAt?: number;
  model?: string;
  tokenUsage?: {
    input: number;
    output: number;
    cache: number;
    total: number;
  };
}

/* 消息路由绑定匹配条件 */
export interface BindingMatch {
  peer?: {
    kind: 'direct' | 'group' | 'channel';
    id: string;
  };
  guildId?: string;
  teamId?: string;
  roles?: string[];
}

/* 消息路由绑定规则 */
export interface BindingRule {
  id: string;
  agentId: string;
  channel: string;
  accountId?: string;
  match?: BindingMatch;
  comment?: string;
  createdAt: number;
  updatedAt?: number;
}

/* Agent 配置更新参数 */
export interface AgentConfigUpdateParams {
  agentId: string;
  identity?: IdentityConfig;
  subagents?: SubagentConfig;
  groupChat?: GroupChatConfig;
  skills?: string[];
  thinkingDefault?: ThinkingLevel;
  reasoningDefault?: ReasoningVisibility;
  fastModeDefault?: boolean;
  verboseDefault?: 'off' | 'on' | 'full';
}
