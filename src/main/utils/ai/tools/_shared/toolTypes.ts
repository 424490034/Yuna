export type ToolPermission =
  | 'allowed'
  | 'denied'
  | 'requires_confirmation'
  | 'read_only';

export type ToolProfile = 'minimal' | 'coding' | 'messaging' | 'full';

export type ToolCategory =
  | 'filesystem'
  | 'runtime'
  | 'web'
  | 'memory'
  | 'sessions'
  | 'ui'
  | 'messaging'
  | 'automation'
  | 'nodes'
  | 'agents'
  | 'media'
  | 'browser'
  | 'network'
  | 'system'
  | 'ai'
  | 'custom';

export type ToolSection =
  | 'fs'
  | 'runtime'
  | 'web'
  | 'memory'
  | 'sessions'
  | 'ui'
  | 'messaging'
  | 'automation'
  | 'nodes'
  | 'agents'
  | 'media';

/**
 * 工具执行上下文
 * 包含工具调用所需的元数据和中止信号
 */
export type ToolExecutionContext = {
  /** 工具调用唯一标识符 */
  toolCallId: string;
  /** 中止信号，用于取消长时间运行的操作 */
  signal?: AbortSignal;
  /** 运行ID */
  runId: string;
  /** 会话Key */
  sessionKey: string;
  /** 工作目录 */
  workspaceDir?: string;
  /** 用户ID */
  userId?: string;
  /** 请求ID */
  requestId?: string;
  /** 时间戳 */
  timestamp: number;
  /** 额外元数据 */
  metadata?: Record<string, unknown>;
};

// info D5: 工具输出转模型可见内容的返回类型（对齐 AI SDK ToolResultOutput 子集）
// info type: 'text' — 模型看到纯文本；type: 'json' — 模型看到 JSON 值
export type ToolModelOutput =
  | { type: 'text'; value: string }
  | { type: 'json'; value: unknown };

// info D5: toModelOutput 回调签名 — 把 execute 返回值转为模型可见内容
// info @param options.toolCallId 工具调用 ID
// info @param options.input 工具入参（类型 T 与 AnyAgentTool<T> 一致）
// info @param options.output execute 返回值（unknown，由 outputSchema 约束实际形态）
// info @returns 模型可见内容（text 或 json）
export type ToolModelOutputFn<T = Record<string, unknown>> = (options: {
  toolCallId: string;
  input: T;
  output: unknown;
}) => ToolModelOutput | Promise<ToolModelOutput>;

/**
 * 通用工具定义
 * 支持带上下文的执行
 */
export type AnyAgentTool<T = Record<string, unknown>> = {
  name: string;
  description: string;
  parameters: unknown;
  /** 执行函数（简化版，向后兼容） */
  execute: (params: T) => Promise<unknown>;
  /** 带上下文的执行函数（推荐） */
  executeWithContext?: (params: T, context: ToolExecutionContext) => Promise<unknown>;
  /** 是否仅限所有者使用 */
  ownerOnly?: boolean;
  /** 是否为危险操作 */
  dangerous?: boolean;
  /** 执行超时时间（毫秒） */
  timeout?: number;
  /** F36: 强制审批标记（true = 始终需要审批，忽略 ToolPolicySnapshot） */
  forceApproval?: boolean;
  /** F37 Edge 重构：按入参条件判定是否需审批（宏工具 agent_step 用，只读 action 放行、危险 action 审批） */
  /** 未设置时按 forceApproval 原逻辑判定；设置时优先调用此回调 */
  needsApprovalInput?: (input: T) => boolean;
  /** 工具分类 */
  category?: ToolCategory;
  /** 工具配置文件 */
  profiles?: ToolProfile[];
  // info D5: 输出 schema（Zod / AI SDK Schema 包装 / 纯 JSON Schema），约束 execute 返回值结构
  // info 对齐 cherry-studio WebSearchTool outputSchema — 用 z.union([successSchema, errorSchema]) 表达成功/失败二态
  // info 不提供时 execute 返回值无结构约束，AI SDK 默认按 unknown 处理
  outputSchema?: unknown;
  // info D5: 启用 provider 级 constrained decoding，让 provider 强制生成符合 outputSchema 的输出
  // info 对齐 cherry-studio strict: true — 需配合 outputSchema 使用，provider 不支持时由 AI SDK 兜底
  strict?: boolean;
  // info D5: 把 execute 返回值转为模型可见内容
  // info 不提供时 AI SDK 默认把返回值 JSON 序列化发给模型（可读性差、浪费 token）
  // info 对齐 cherry-studio webLookupModelOutput — 错误降级为文案、成功透传 json
  toModelOutput?: ToolModelOutputFn<T>;
};

/**
 * 完整的工具定义
 */
export type ToolDefinition = {
  name: string;
  description: string;
  category: ToolCategory;
  section?: ToolSection;
  profiles?: ToolProfile[];
  permission: ToolPermission;
  dangerous?: boolean;
  timeout?: number;
  schema?: Record<string, unknown>;
};

export type ToolExecutionResult<T = unknown> = {
  success: boolean;
  data?: T;
  error?: string;
  executionTimeMs: number;
  /** 工具调用ID */
  toolCallId?: string;
  /** 是否被中止 */
  aborted?: boolean;
};

export type ToolMiddleware = (
  context: ToolExecutionContext,
  next: () => Promise<ToolExecutionResult>,
) => Promise<ToolExecutionResult>;

export type ToolRegistry = Map<string, ToolDefinition>;

export type ToolPermissionRule = {
  toolName: string;
  pattern?: string;
  permission: ToolPermission;
  reason?: string;
};

export type FileSystemPolicy = {
  allowedPaths?: string[];
  deniedPaths?: string[];
  readOnlyPaths?: string[];
  maxFileSize?: number;
  allowedExtensions?: string[];
  deniedExtensions?: string[];
};

export type BrowserPolicy = {
  allowedDomains?: string[];
  deniedDomains?: string[];
  allowDownloads?: boolean;
  allowPopups?: boolean;
  maxTabs?: number;
  headless?: boolean;
};

export type NetworkPolicy = {
  allowedPorts?: number[];
  deniedPorts?: number[];
  allowedHosts?: string[];
  deniedHosts?: string[];
  timeout?: number;
  maxRequests?: number;
};

export type PolicyConfig = {
  filesystem?: FileSystemPolicy;
  browser?: BrowserPolicy;
  network?: NetworkPolicy;
  global?: {
    maxToolExecutionTime?: number;
    maxConcurrentTools?: number;
    enableLogging?: boolean;
  };
};

export type ToolMetrics = {
  name: string;
  executionCount: number;
  successCount: number;
  failureCount: number;
  totalExecutionTimeMs: number;
  lastExecutionAt?: number;
};

export type ToolMetricsRegistry = Map<string, ToolMetrics>;

export type BrowserSession = {
  sessionId: string;
  tabs: Map<string, BrowserTab>;
  activeTabId?: string;
  createdAt: number;
};

export type BrowserTab = {
  id: string;
  url: string;
  title: string;
  active: boolean;
  createdAt: number;
};

export type BrowserOptions = {
  headless?: boolean;
  userDataDir?: string;
  viewport?: { width: number; height: number };
  userAgent?: string;
  timeout?: number;
};

export type BrowserActionResult = {
  success: boolean;
  data?: unknown;
  error?: string;
};

export type SystemInfo = {
  platform: string;
  arch: string;
  cpuCount: number;
  totalMemory: number;
  freeMemory: number;
  hostname: string;
  homeDir: string;
  tempDir: string;
  uptime: number;
  nodeVersion: string;
};

export type CpuInfo = {
  model: string;
  speed: number;
  times: {
    user: number;
    nice: number;
    sys: number;
    idle: number;
    irq: number;
  };
};

export type MemoryInfo = {
  total: number;
  free: number;
  used: number;
  freePercentage: number;
};

export type DiskInfo = {
  fs: string;
  type: string;
  size: number;
  used: number;
  available: number;
  mountPoint: string;
};

export function createToolMetrics(name: string): ToolMetrics {
  return {
    name,
    executionCount: 0,
    successCount: 0,
    failureCount: 0,
    totalExecutionTimeMs: 0,
  };
}

export function updateToolMetrics(
  metrics: ToolMetrics,
  success: boolean,
  executionTimeMs: number,
): void {
  metrics.executionCount += 1;
  if (success) {
    metrics.successCount += 1;
  } else {
    metrics.failureCount += 1;
  }
  metrics.totalExecutionTimeMs += executionTimeMs;
  metrics.lastExecutionAt = Date.now();
}

export function calculateToolMetrics(metrics: ToolMetrics): {
  avgExecutionTimeMs: number;
  successRate: number;
} {
  const avgExecutionTimeMs =
    metrics.executionCount > 0
      ? metrics.totalExecutionTimeMs / metrics.executionCount
      : 0;
  const successRate =
    metrics.executionCount > 0
      ? metrics.successCount / metrics.executionCount
      : 0;
  return { avgExecutionTimeMs, successRate };
}
