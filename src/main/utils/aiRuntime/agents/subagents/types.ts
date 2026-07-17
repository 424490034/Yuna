// info 子智能体统一类型定义
// info 预置（builtin）+ 用户自定义（custom）共用此类型，差异通过 source 字段区分

import type { FeatureAgentType } from '../../core/agentLifecycle';

// info 子智能体来源类型
export type SubagentSource = 'builtin' | 'custom';

// info 子智能体记忆配置（可选，默认全开）
export interface SubagentMemoryConfig {
  // info 保留最近消息数（默认 50）
  lastMessages?: number;
  // info working memory：resource-scoped 跨会话持久化结构化用户数据（默认 true）
  workingMemory?: boolean;
  // info observational memory：后台 agent 压缩旧消息为观察（默认 true）
  observationalMemory?: boolean;
  // info semantic recall：按语义召回相关历史（默认 true，需 vector+embedder）
  semanticRecall?: boolean;
}

// info MCP 模式：auto=自动(默认)，manual=手动选择，disabled=禁用
export type McpMode = 'auto' | 'manual' | 'disabled';

// info 子智能体统一配置接口
// info 预置与自定义共用，tools/modelRef/allowedCallers 字段语义见架构设计文档
export interface SubagentConfig {
  // info 唯一标识（builtin:xxx / custom:xxx）
  id: string;
  // info 显示名称
  name: string;
  // info 来源
  source: SubagentSource;
  // info 系统提示词
  systemPrompt: string;
  // info 何时调用（供主 Agent 判断调用时机，Mastra Agent 的 description）
  whenToCall: string;
  // info 工具白名单（继承主 Agent 工具池后裁剪，空=继承全部）
  tools: string[];
  // info MCP 服务器白名单（继承主 Agent MCP 工具后过滤，空=继承全部 MCP 工具）
  mcpServers?: string[];
  // info MCP 模式（auto=自动包含全部/按白名单过滤，manual=仅白名单，disabled=禁用全部）
  mcpMode?: McpMode;
  // info 模型引用（null = 运行时继承主 Agent 当前模型）
  modelRef: string | null;
  // info 记忆配置（可选，默认全开）
  memory?: SubagentMemoryConfig;

  // info ── 以下字段仅 custom 来源有效 ──
  // info 调用权限：允许调用本子智能体的主 Agent 列表（空=全部主 Agent 可调）
  allowedCallers?: FeatureAgentType[];
  // info 创建时间戳
  createdAt?: number;
  // info 更新时间戳
  updatedAt?: number;
}

// info 预置子智能体运行时状态
export interface BuiltinSubagentState {
  // info 预置子智能体 ID
  id: string;
  // info 是否启用（false = 主 Agent 不可调用）
  enabled: boolean;
}

// info 创建自定义子智能体参数
export interface CreateCustomSubagentParams {
  // info 显示名称（≤20）
  name: string;
  // info 系统提示词（≤10000）
  systemPrompt: string;
  // info 英文标识（≤50，运行时加 custom: 前缀）
  slug: string;
  // info 何时调用（≤5000）
  whenToCall: string;
  // info 工具白名单
  tools: string[];
  // info MCP 服务器白名单
  mcpServers?: string[];
  // info MCP 模式（auto=自动，manual=手动选择，disabled=禁用）
  mcpMode?: McpMode;
  // info 模型引用（null = 继承主 Agent）
  modelRef?: string | null;
  // info 调用权限（空=全部可调）
  allowedCallers?: FeatureAgentType[];
  // info 记忆配置
  memory?: SubagentMemoryConfig;
}

// info 更新自定义子智能体参数
export interface UpdateCustomSubagentParams {
  // info 子智能体 ID（custom:xxx）
  agentId: string;
  // info 更新字段（部分更新，slug 不可改）
  patch: Partial<Omit<SubagentConfig, 'id' | 'source' | 'createdAt'>>;
}

// info 列出全部子智能体响应
export interface SubagentListResponse {
  // info 全部子智能体（预置在前 + 自定义在后）
  agents: SubagentConfig[];
  // info 预置子智能体禁用状态映射（id → enabled）
  builtinStates: Record<string, boolean>;
}

// info spawn_subagent 工具调用参数
export interface SpawnSubagentArgs {
  // info 子智能体标识（builtin:xxx / custom:xxx）
  agentId: string;
  // info 子任务描述（必须详细，子智能体无主对话上下文）
  task: string;
}

// info spawn_subagent 工具返回结果
export interface SpawnSubagentResult {
  // info 子智能体聚合回复文本
  result: string;
  // info 执行状态
  status: 'completed' | 'failed';
  // info 错误信息（status=failed 时）
  error?: string;
}
