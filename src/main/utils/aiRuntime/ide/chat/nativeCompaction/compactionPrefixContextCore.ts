/**
 * 压缩前缀装配核心：把本轮实际发送的 system / tools 归一为压缩请求前缀。
 *
 * 口径：system 文本与 tools 定义只做「线上形状」转换，不做重排或补默认字段，
 * 保证压缩请求与常规请求取自同一来源（同一轮装配结果）。
 */

/** system 线上形状（字符串或多段 system 消息） */
export type CompactionSystemSource =
  | string
  | ReadonlyArray<{ content?: unknown }>;

/** tools 线上形状（工具名映射或已展开定义列表） */
export type CompactionToolsSource =
  | Record<string, unknown>
  | readonly unknown[];

/** 前缀装配入参 */
export interface CompactionPrefixSource {
  /** 本轮实际发送的 system */
  system?: CompactionSystemSource;
  /** 本轮实际发送的 tools */
  tools?: CompactionToolsSource;
}

/** 前缀装配结果 */
export interface CompactionPrefixContext {
  /** 归一后的 system 文本 */
  system?: string;
  /** 归一后的 Anthropic tools 定义 */
  tools: unknown[];
}

/** system 源 → 线上文本（多段按发送顺序以空行连接） */
export function renderCompactionSystemText(
  system: CompactionSystemSource | undefined,
): string | undefined {
  if (typeof system === 'string') {
    return system.length > 0 ? system : undefined;
  }
  if (!Array.isArray(system)) {
    return undefined;
  }
  const parts = system
    .map((item) => (typeof item?.content === 'string' ? item.content : ''))
    .filter((text) => text.length > 0);
  return parts.length > 0 ? parts.join('\n\n') : undefined;
}

/** 单个工具定义 → Anthropic 线上形状（保留头部缓存断点，压缩请求复用主轮缓存前缀） */
function toAnthropicTool(name: string, definition: unknown): Record<string, unknown> {
  const record =
    definition && typeof definition === 'object'
      ? (definition as Record<string, unknown>)
      : {};
  // info providerOptions.anthropic.cacheControl → Anthropic 工具级 cache_control
  const providerOptions =
    record.providerOptions && typeof record.providerOptions === 'object'
      ? (record.providerOptions as Record<string, unknown>)
      : undefined;
  const anthropic =
    providerOptions?.anthropic && typeof providerOptions.anthropic === 'object'
      ? (providerOptions.anthropic as Record<string, unknown>)
      : undefined;
  const cacheControl = anthropic?.cacheControl;
  return {
    name,
    description: typeof record.description === 'string' ? record.description : '',
    input_schema:
      record.inputSchema ?? record.input_schema ?? record.parameters ?? { type: 'object' },
    ...(cacheControl !== undefined ? { cache_control: cacheControl } : {}),
  };
}

/**
 * 剥离压缩工具定义上的 cache_control（端点拒绝 cache_control 时的降级重试副本）。
 * @param tools 压缩工具定义数组
 * @returns 去掉 cache_control 的新数组（无命中零拷贝直通）
 */
export function stripCompactionToolCacheControl(tools: readonly unknown[]): unknown[] {
  let changed = false;
  const next = tools.map((tool) => {
    if (!tool || typeof tool !== 'object') {
      return tool;
    }
    const record = tool as Record<string, unknown>;
    if (!('cache_control' in record)) {
      return tool;
    }
    const copy = { ...record };
    delete copy.cache_control;
    changed = true;
    return copy;
  });
  return changed ? next : [...tools];
}

/**
 * tools 源 → Anthropic 线上定义：
 * 工具名映射补齐 name；已展开且带 name 的定义保持原字段（避免二次改写）。
 */
export function toAnthropicCompactionTools(
  tools: CompactionToolsSource | undefined,
): unknown[] {
  if (!tools) {
    return [];
  }
  if (Array.isArray(tools)) {
    return tools.map((tool) => {
      const record =
        tool && typeof tool === 'object' ? (tool as Record<string, unknown>) : {};
      if (typeof record.name === 'string' && record.name) {
        return record.input_schema
          ? record
          : toAnthropicTool(record.name, record);
      }
      return record;
    });
  }
  return Object.entries(tools).map(([name, definition]) =>
    toAnthropicTool(name, definition),
  );
}

/** 装配压缩前缀（system + tools 同口径转换） */
export function buildCompactionPrefixContext(
  source: CompactionPrefixSource,
): CompactionPrefixContext {
  const system = renderCompactionSystemText(source.system);
  return {
    ...(system ? { system } : {}),
    tools: toAnthropicCompactionTools(source.tools),
  };
}
