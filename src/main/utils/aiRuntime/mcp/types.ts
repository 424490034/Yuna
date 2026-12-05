// info MCP 管理器专用类型定义

// info 传输类型
export type McpTransportType = 'stdio' | 'sse' | 'streamableHttp' | 'inMemory';

// info MCP server 来源(区分内置/手动/导入等)
export type McpServerInstallSource = 'builtin' | 'manual' | 'imported' | 'market' | 'protocol' | 'workspace' | 'agent' | 'unknown';

// info MCP Server 配置（对前端）
export interface McpServerConfig {
  // info 唯一 ID
  id: string;
  // info 用户可读名称
  name: string;
  // info 传输类型
  transport: McpTransportType;
  // info stdio 专用
  command?: string;
  // info stdio 专用
  args?: string[];
  // info stdio 专用
  env?: Record<string, string>;
  // info sse/http 专用
  baseUrl?: string;
  // info sse/http 专用
  headers?: Record<string, string>;
  // info sse/http 专用：自定义 CA（PEM 内容或 PEM 文件路径，可选）
  extraCa?: string;
  // info 自动连接
  autoStart: boolean;
  // info 自动批准工具
  autoApproveTools: string[];
  // info 被禁用的工具名列表（工具级管理）
  disabledTools: string[];
  // info 被禁用自动批准的工具名列表
  disabledAutoApproveTools: string[];
  // info 是否已信任（stdio Server 安全门控，首次启动需确认）
  isTrusted: boolean;
  // info 排序权重（数字越小越靠前，默认 0）
  sortOrder: number;
  // info 启用状态
  isActive: boolean;
  // info 共享给 OpenClaw
  shareWithOpenclaw: boolean;
  // info 超时（毫秒）
  timeout?: number;
  // info 是否为长时运行 server（启用进度重置超时 resetTimeoutOnProgress + 10 分钟最大总超时）
  longRunning?: boolean;
  // info 是否向系统提示注入 server 自述 instructions（缺省 true，false 时关闭注入）
  instructions?: boolean;
  // info 是否为内置 server（内置不可启停/删除/编辑）
  isBuiltin?: boolean;
  // info 内置 server 稳定标识（inMemory 传输路由用）
  builtinId?: string;
  // info server 来源(用于 UI 展示与权限判断)
  source?: McpServerInstallSource;
  // info 创建时间
  createdAt: number;
  // info 更新时间
  updatedAt: number;
}

// info 创建配置参数
export type CreateMcpServerParams = Omit<
  McpServerConfig,
  'id' | 'createdAt' | 'updatedAt'
>;

// info 更新配置参数
export type UpdateMcpServerParams = Partial<CreateMcpServerParams>;

// info Server 运行时状态
export type McpServerRuntimeState =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'crashed'
  | 'error'
  | 'pending-trust';

// info MCP 工具调用指标（脱敏后的聚合与最近错误）
export interface McpToolCallMetrics {
  // info 成功调用次数
  successCount: number;
  // info 失败调用次数
  failureCount: number;
  // info 已完成调用总次数
  totalCount: number;
  // info 最近一次调用耗时（毫秒）
  lastDurationMs?: number;
  // info 平均调用耗时（毫秒，四舍五入）
  averageDurationMs?: number;
  // info 最近一次失败错误（已脱敏、限长）
  lastError?: string;
  // info 最近一次失败时间戳
  lastErrorAt?: number;
}

// info 运行时状态信息
export interface McpServerRuntimeInfo {
  // info server ID
  serverId: string;
  // info 当前状态
  status: McpServerRuntimeState;
  // info 工具数量（connected 时有效）
  toolCount?: number;
  // info 错误信息
  error?: string;
  // info Server 版本号（connected 时有效）
  version?: string;
  // info 完整工具列表（含 inputSchema，connected 时有效）
  tools?: McpTool[];
  // info 工具调用指标（无调用数据时不出现，保持旧字段兼容）
  toolMetrics?: McpToolCallMetrics;
}

// info 连接状态变更事件（IPC 广播增量推送体）
export interface McpStatusEvent {
  // info server ID
  serverId: string;
  // info 变更后状态
  state: McpServerRuntimeState;
  // info 工具数量
  toolCount: number;
  // info 错误信息（仅 error/crashed 等异常态携带）
  error?: string;
  // info 工具调用指标（无调用数据时不出现，保持旧字段兼容）
  toolMetrics?: McpToolCallMetrics;
}

// info 内置 server 按需连接状态（启动不连接，首次使用/打开设置时连接）
export type McpBuiltinLazyState = 'idle' | 'connecting' | 'ready' | 'failed';

// info 内置 server 按需连接状态详情
export interface McpBuiltinLazyStateInfo {
  // info 当前状态
  state: McpBuiltinLazyState;
  // info 失败原因（仅 failed 携带）
  error?: string;
  // info 工具数量（ready 时有效）
  toolCount?: number;
}

// info MCP 列表 API 响应
export interface McpListResponse {
  // info 配置列表
  servers: McpServerConfig[];
  // info 运行时状态映射（serverId → runtime info）
  runtimes: Record<string, McpServerRuntimeInfo>;
  // info 内置 server 按需连接状态映射（仅内置 server）
  builtinConnections?: Record<string, McpBuiltinLazyStateInfo>;
}

// info server 来源（配置持久化 / IDE 临时 / 运行时挂载）
export type McpServerSummaryOrigin = 'config' | 'ephemeral' | 'mounted';

// info server 摘要（mount/describe/list 统一返回）
export interface McpServerSummary {
  // info server ID
  serverId: string;
  // info 用户可读名称
  name: string;
  // info 来源
  origin: McpServerSummaryOrigin;
  // info 运行时状态
  status: McpServerRuntimeState;
  // info 工具数量
  toolCount?: number;
  // info 错误信息
  error?: string;
}

// info 通用操作响应
export interface McpActionResponse {
  // info 操作结果
  ok: boolean;
  // info serverId（创建时返回）
  serverId?: string;
  // info 错误信息
  error?: string;
}

// info MCP 工具注解（协议 annotations 字段子集；readOnlyHint 用于防重放只读判定）
export interface McpToolAnnotations {
  // info 工具的人类可读标题
  title?: string;
  // info 只读提示：true 表示工具不修改环境（防重放据此允许重试）
  readOnlyHint?: boolean;
  // info 破坏性提示：true 表示工具可能产生破坏性副作用
  destructiveHint?: boolean;
  // info 幂等提示：true 表示重复调用结果一致
  idempotentHint?: boolean;
  // info 开放世界提示：true 表示工具可能与外部环境交互
  openWorldHint?: boolean;
}

// info MCP 工具描述
export interface McpTool {
  // info 工具名（不含前缀）
  name: string;
  // info 工具描述
  description?: string;
  // info 输入参数 JSON Schema
  inputSchema: Record<string, unknown>;
  // info 工具注解（防重放只读判定依据；未声明按副作用处理）
  annotations?: McpToolAnnotations;
  // info 所属 server ID
  serverId: string;
  // info 所属 server 名称
  serverName: string;
}

// info MCP 工具调用内容 Part
export type McpContentPart =
  | { type: 'text'; text: string }
  | { type: 'image'; data: string; mimeType: string }
  | { type: 'audio'; data: string; mimeType: string }
  | { type: 'resource'; resource: { uri: string; mimeType?: string; text?: string; blob?: string } }
  | {
      type: 'resource_link';
      uri: string;
      name?: string;
      title?: string;
      description?: string;
      mimeType?: string;
    };

// info MCP 资源描述
export interface McpResource {
  uri: string;
  name?: string;
  description?: string;
  mimeType?: string;
}

// info MCP 资源内容
export interface McpResourceContent {
  uri: string;
  mimeType?: string;
  text?: string;
  blob?: string;
  /** 全部 content 块（多块资源完整返回；首块字段平铺兼容既有消费方） */
  contents?: Array<{
    uri: string;
    mimeType?: string;
    text?: string;
    blob?: string;
  }>;
}

// info MCP 提示模板
export interface McpPrompt {
  name: string;
  description?: string;
  arguments?: Array<{ name: string; description?: string; required?: boolean }>;
}

// info MCP 提示模板内容
export interface McpPromptContent {
  messages: Array<{ role: string; content: unknown }>;
}

// info MCP Server 日志条目
export interface McpServerLogEntry {
  timestamp: number;
  level: 'debug' | 'info' | 'warn' | 'error' | 'stderr' | 'stdout';
  message: string;
  data?: unknown;
  source?: string;
}

// info MCP 工具调用响应
export interface McpCallToolResponse {
  // info 内容 parts
  content: McpContentPart[];
  // info 结构化内容（MCP 2025-06-18 规范，server 返回的结构化数据，透传 SDK CallToolResult.structuredContent）
  structuredContent?: unknown;
  // info 是否为错误响应
  isError: boolean;
}

// info MCP 工具调用进度广播载荷（message 为已格式化展示文案：home 缩写 + 行宽截断）
export interface McpToolProgressPayload {
  // info 工具调用 ID
  callId: string;
  // info 进度比率（0-1）
  progress: number;
  // info 服务端声明的总量（缺失时计数退化为裸进度值）
  total?: number;
  // info 服务端进度消息（已折叠单行并截断）
  message?: string;
}

// info JSON 导入格式中的单个 server 条目
// info 兼容 Claude Desktop / Cline 等标准 mcpServers 格式
export interface McpServerEntry {
  // info 传输类型（兼容大小写）
  type?: string;
  // info stdio 命令
  command?: string;
  // info stdio 参数
  args?: string[];
  // info 环境变量
  env?: Record<string, string>;
  // info SSE/HTTP URL
  url?: string;
  // info 请求头
  headers?: Record<string, string>;
}

// info JSON 导入格式
export interface McpImportConfig {
  // info mcpServers 对象（标准格式）
  mcpServers: Record<string, McpServerEntry>;
}

// info 导入结果条目
export interface McpImportResult {
  // info server 名称
  name: string;
  // info 是否成功
  success: boolean;
  // info 错误信息
  error?: string;
  // info 生成的 serverId
  serverId?: string;
}
