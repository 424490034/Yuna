// info 子智能体统一类型定义
// info 预置（builtin）+ 用户自定义（custom）共用此类型，差异通过 source 字段区分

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

// info 权限模式
export type PermissionMode = 'default' | 'acceptEdits' | 'bypassPermissions' | 'plan';

/** @deprecated 使用 PermissionMode */
// info MCP 模式：auto=自动(默认)，manual=手动选择，disabled=禁用
export type McpMode = 'auto' | 'manual' | 'disabled';

// info Agent 统一配置接口
// info 预置与自定义共用，包含 22 个字段，涵盖 Basic / Prompt / Tools / Advanced 四个 Tab
export interface AgentConfig {
  // info 唯一标识（builtin:xxx / custom:xxx）
  id: string;
  // info 显示名称
  name: string;
  // info 来源
  source: SubagentSource;

  // Basic Tab
  // info 头像（默认 '🤖'）
  avatar: string;
  // info 描述（可选）
  description?: string;
  // info 系统提示词
  systemPrompt: string;
  // info 模型引用（null = 运行时继承主 Agent 当前模型）
  modelRef: string | null;
  // info 规划模型引用（null = 不启用规划模式）
  planModelRef?: string | null;
  // info 小模型引用（null = 不启用小模型加速）
  smallModelRef?: string | null;
  // info 权限模式
  permissionMode: PermissionMode;
  // info 是否可作为子智能体被调用（替代 allowedCallers），默认 true
  callableAsSubagent: boolean;
  // info 是否可通过 API 调用，默认 false
  apiCallable: boolean;
  // info 是否启用心跳检测，默认 false
  heartbeatEnabled: boolean;
  // info 心跳检测间隔（秒）
  heartbeatInterval?: number;

  // Prompt Tab
  // info 何时调用（供主 Agent 判断调用时机，Mastra Agent 的 description）
  whenToCall: string;
  // info 记忆配置（可选，默认全开）
  memory?: SubagentMemoryConfig;

  // Tools Tab
  // info 禁用工具黑名单（空 = 不限制），默认 []
  disabledTools: string[];
  // info MCP 工具列表（替代 mcpServers + mcpMode），默认 []
  mcps: string[];
  // info Skills 白名单：undefined = 继承全部；空数组 = 不加载；非空按名称/slug 或通配允许
  skills?: string[];
  // info 显式技能路径（可重复）：在发现技能之外额外加载，同名替换
  skillPaths?: string[];

  // Advanced Tab
  // info 环境变量
  envVars?: Record<string, string>;
  // info 最大对话轮次
  maxTurns?: number;

  // 元数据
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

// info 创建自定义 Agent 参数
export interface CreateCustomAgentParams {
  // info 显示名称（≤20）
  name: string;
  // info 英文标识（≤50，运行时加 custom: 前缀）
  slug: string;
  // info 头像（默认 '🤖'）
  avatar?: string;
  // info 描述（可选）
  description?: string;
  // info 系统提示词（≤10000）
  systemPrompt: string;
  // info 何时调用（≤5000）
  whenToCall: string;
  // info 模型引用（null = 继承主 Agent）
  modelRef?: string | null;
  // info 规划模型引用
  planModelRef?: string | null;
  // info 小模型引用
  smallModelRef?: string | null;
  // info 权限模式（默认 'default'）
  permissionMode?: PermissionMode;
  // info 是否可作为子智能体被调用（默认 true）
  callableAsSubagent?: boolean;
  // info 是否可通过 API 调用（默认 false）
  apiCallable?: boolean;
  // info 是否启用心跳检测（默认 false）
  heartbeatEnabled?: boolean;
  // info 心跳检测间隔（秒）
  heartbeatInterval?: number;
  // info 禁用工具黑名单（默认 []）
  disabledTools?: string[];
  // info MCP 工具列表（默认 []）
  mcps?: string[];
  // info Skills 白名单（undefined = 继承全部）
  skills?: string[];
  // info 显式技能路径（可重复）
  skillPaths?: string[];
  // info 环境变量
  envVars?: Record<string, string>;
  // info 最大对话轮次
  maxTurns?: number;
  // info 记忆配置
  memory?: SubagentMemoryConfig;
}

// info 更新自定义 Agent 参数
export interface UpdateCustomAgentParams {
  // info Agent ID（custom:xxx）
  agentId: string;
  // info 更新字段（部分更新，slug 不可改）
  patch: Partial<Omit<AgentConfig, 'id' | 'source' | 'createdAt'>>;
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

// ── 向后兼容的类型别名 ──

/** @deprecated 使用 AgentConfig */
export type SubagentConfig = AgentConfig;

/** @deprecated 使用 CreateCustomAgentParams */
export type CreateCustomSubagentParams = CreateCustomAgentParams;

/** @deprecated 使用 UpdateCustomAgentParams */
export type UpdateCustomSubagentParams = UpdateCustomAgentParams;