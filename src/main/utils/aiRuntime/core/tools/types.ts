// info 工具作用域门控的评估上下文
// info FeatureAgent 调用 selectActive() 时传入，用于过滤工具
export interface ToolApplyScope {
  // info Feature 类型：edge / wallpaper / desktop / system
  featureType: string;
  // info Provider ID（可选，用于 Provider 级工具过滤）
  providerId?: string;
  // info 模型 ID（可选，用于模型级工具过滤）
  modelId?: string;
  // info 显式启用的工具名称集合（空集表示不过滤）
  enabledToolIds?: ReadonlySet<string>;
  // info 已配置的绘画模型 ID（可选，用于 generate_image 门控）
  paintingModel?: string;
  /** @deprecated 使用 assistant.settings.enableGenerateImage 替代 */
  enableGenerateImage?: boolean;
  // info 助手设置（per-assistant 模式，用于 generate_image 双门控之一）
  assistant?: {
    settings?: {
      enableGenerateImage?: boolean;
    };
  };
  // info 当前请求是否携带文件附件（可选，用于 read_file 门控）
  hasFileAttachments?: boolean;
}

// info ToolRegistry 中单个工具的条目
export interface ToolEntry {
  // info 工具唯一名称（如 web__search、askUserQuestion）
  name: string;
  // info 工具命名空间（builtin / web / kb / custom / mcp:*）
  namespace: string;
  // info 工具描述，显示给 AI 模型
  description: string;
  // info 延迟曝光策略：never=始终内联, always=始终延迟, auto=根据预算自动
  defer: 'never' | 'auto' | 'always';
  // info 作用域过滤函数：返回 true 表示该工具适用于传入的 scope
  applies?: (scope: ToolApplyScope) => boolean;
  // info Vercel AI SDK Tool 实例
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  tool: any;
}

// info 工具查询过滤器（用于 getAll / getByNamespace）
export interface ToolFilter {
  // info 按命名空间过滤
  namespace?: string;
  // info 按名称/描述模糊匹配
  query?: string;
}

// info 延迟曝光计算上下文
export interface DeferContext {
  // info 候选 auto 延迟工具列表
  autoCandidates: ToolEntry[];
  // info 当前上下文窗口大小（Token 数）
  contextWindow?: number;
}

// info 从 ToolEntry[] 构建 ToolSet 的参数
export interface ToolSetBuildParams {
  // info 工具条目列表
  entries: ToolEntry[];
  // info 是否应用延迟曝光
  applyDefer?: boolean;
  // info 上下文窗口大小（用于 auto 延迟决策）
  contextWindow?: number;
}

// info 内置工具执行上下文
export interface BuiltinToolContext {
  // info Feature 类型
  featureType: string;
  // info 中止信号
  signal?: AbortSignal;
}
