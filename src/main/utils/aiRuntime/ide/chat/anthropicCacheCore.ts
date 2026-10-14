/**
 * anthropicCacheCore — Anthropic prompt cache 断点注入纯核心（洋葱圈 Core 层）
 * 参考 Yuna anthropicPromptCache 的断点策略：
 * - system 提示词整体可缓存（服务端 system 单块承载）
 * - 每轮请求恰在尾部消息挂断点（≤4 断点约束由 provider 校验兜底）
 * 实现细节按 ai-sdk 透传约定：消息级 providerOptions.anthropic.cacheControl。
 */

/** cache 断点消息形状（与 ai-sdk ModelMessage 的 role/content/providerOptions 子集兼容） */
export type CacheBreakpointMessage = {
  role: string;
  content: unknown;
  providerOptions?: Record<string, unknown>;
};

/**
 * env DISABLE_PROMPT_CACHING 真值（1/true/on/yes）时全局关闭——
 * 第三方 Anthropic 兼容网关不支持 cache_control 时可经此开关降级为普通请求
 */
export function isAnthropicPromptCachingEnabled(): boolean {
  const raw = (process.env.DISABLE_PROMPT_CACHING ?? '').trim().toLowerCase();
  return !['1', 'true', 'on', 'yes'].includes(raw);
}

/** decimation 锚点间隔（每 N 个 user turn 一个历史缓存锚点；IDE ANTHROPIC_DECIMATION_INTERVAL 同值） */
export const CACHE_DECIMATION_INTERVAL = 15;

/** Anthropic 每请求断点上限（system/tool 头断点 + 消息断点合计） */
export const ANTHROPIC_MAX_BREAKPOINTS = 4;

/** 消息断点默认预算（无头部工具断点时；system 断点独立由调用方承载） */
export const ANTHROPIC_MAX_MESSAGE_BREAKPOINTS = 3;

/** 挂工具定义头部断点后收紧的消息断点预算（2 头断点 + 2 消息断点 = 4） */
export const ANTHROPIC_MESSAGE_BUDGET_WITH_TOOL_BREAKPOINT = 2;

/**
 * 消息断点索引选择（纯函数，升序返回，至多 messageBudget 个；system/tool 断点由调用方另计）：
 * 优先级 1 尾部候选：最后一条非 assistant 消息（本轮新 user/tool_result，写入下轮缓存条目）；
 * 优先级 2 最新 decimation 锚点：第 interval 倍数的 user turn 起始消息（达标时入选，长会话稳定锚点）；
 * 优先级 3 stable-prefix 主断点：倒数第二条非 assistant（仅一条时取它本身）。
 * 按优先级去重取前 budget 个后升序输出；assistant 消息永不承载。
 */
export function selectCacheBreakpointIndexes(
  messages: CacheBreakpointMessage[],
  opts?: { decimationInterval?: number; messageBudget?: number },
): number[] {
  const interval = Math.max(1, opts?.decimationInterval ?? CACHE_DECIMATION_INTERVAL);
  const budget = Math.max(1, opts?.messageBudget ?? ANTHROPIC_MAX_MESSAGE_BREAKPOINTS);
  // info 从尾向前收集非 assistant 位置（unshift 还原为升序）；user turn 起始 = 首条或前一条非 user 的 user 消息
  const nonAssistant: number[] = [];
  const userTurnStarts: number[] = [];
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const role = messages[i].role;
    if (role !== 'assistant') {
      nonAssistant.unshift(i);
    }
    if (
      role === 'user' &&
      (i === 0 || messages[i - 1].role !== 'user')
    ) {
      userTurnStarts.unshift(i);
    }
  }
  if (nonAssistant.length === 0) {
    return [];
  }
  // info 尾部候选（本轮新 user/tool_result）
  const tail = nonAssistant[nonAssistant.length - 1];
  // info stable-prefix：尾部前第二条非 assistant（仅一条时取它本身）
  const stablePrefix =
    nonAssistant.length >= 2 ? nonAssistant[nonAssistant.length - 2] : tail;
  // info 最新 decimation 锚点：已达标 turn 数（向下取整到 interval 倍数）对应的最新一个起始消息
  const reached = userTurnStarts.length - (userTurnStarts.length % interval);
  const anchor = reached >= interval ? userTurnStarts[reached - 1] : undefined;
  // info 按优先级（尾 > 锚点 > stable-prefix）去重取前 budget 个后升序
  const picked: number[] = [];
  for (const idx of [tail, anchor, stablePrefix]) {
    if (idx === undefined || picked.includes(idx)) {
      continue;
    }
    if (picked.length >= budget) {
      break;
    }
    picked.push(idx);
  }
  return picked.sort((x, y) => x - y);
}

/**
 * 工具定义头部断点（纯函数，不改原 record）：最后一个工具定义挂 ephemeral cache_control。
 * tools 在 wire 最前，头部断点使工具 schema 在 system 文本漂移时仍命中缓存。
 * 仅在启用缓存且有工具时挂；返回浅拷贝 record（命中工具对象亦克隆，避免跨轮共享对象被污染）。
 * @param tools 工具集 record（键序即 wire 序）
 * @param enabled 是否启用（false 原样返回）
 */
export function markLastToolCacheBreakpoint<T extends Record<string, unknown>>(
  tools: T,
  enabled: boolean,
): T {
  const names = Object.keys(tools);
  if (!enabled || names.length === 0) {
    return tools;
  }
  const lastName = names[names.length - 1];
  const lastTool = tools[lastName];
  if (typeof lastTool !== 'object' || lastTool === null) {
    return tools;
  }
  const tool = lastTool as Record<string, unknown>;
  const prevProviderOptions = tool.providerOptions;
  return {
    ...tools,
    [lastName]: {
      ...tool,
      providerOptions: {
        ...(typeof prevProviderOptions === 'object' && prevProviderOptions !== null
          ? (prevProviderOptions as Record<string, unknown>)
          : {}),
        anthropic: {
          ...(typeof (prevProviderOptions as Record<string, unknown> | undefined)?.anthropic ===
            'object' &&
          (prevProviderOptions as { anthropic?: unknown }).anthropic !== null
            ? ((prevProviderOptions as { anthropic: Record<string, unknown> }).anthropic)
            : {}),
          cacheControl: { type: 'ephemeral' },
        },
      },
    },
  } as T;
}

/**
 * 消息序列挂 ephemeral cache 断点（浅拷贝，不改原数组）
 * 多断点策略（selectCacheBreakpointIndexes）：stable-prefix 主断点保留跨轮命中语义，
 * 达标时叠加最新 decimation 历史锚点与尾部候选（中段前缀可命中缓存，长会话降本）。
 * Anthropic 每请求上限 4 断点：system 断点 1 个（调用方 baseSystem 块承载）+ 本函数 ≤3 个消息断点。
 * assistant 消息不承载断点（Anthropic 侧会忽略）。
 */
export function applyAnthropicCacheBreakpoints<T extends CacheBreakpointMessage>(
  messages: T[],
  opts?: { decimationInterval?: number; messageBudget?: number },
): T[] {
  // info env 关闭：原样返回，不挂任何断点
  if (!isAnthropicPromptCachingEnabled()) {
    return messages;
  }
  // info stripExistingCacheControls：先剥离全部既有标记再挂本次断点集合，
  // 保证断点集合恰好等于选择函数产出——任何路径带入的 cacheControl（缓存复用/回放/未来调用方）
  // 不会累积成超限断点触发 provider 400
  const stripped = messages.map((m) => {
    const anthropic = (m.providerOptions as Record<string, unknown> | undefined)?.anthropic as
      | Record<string, unknown>
      | undefined;
    if (!anthropic || !('cacheControl' in anthropic)) {
      return m;
    }
    const nextAnthropic = { ...anthropic };
    delete nextAnthropic.cacheControl;
    return {
      ...m,
      providerOptions: { ...(m.providerOptions ?? {}), anthropic: nextAnthropic },
    } as T;
  });
  const targetIndexes = new Set(selectCacheBreakpointIndexes(stripped, opts));
  if (targetIndexes.size === 0) {
    return messages;
  }
  return stripped.map((m, idx) => {
    if (!targetIndexes.has(idx)) {
      return m;
    }
    // info 保留既有 providerOptions 其余键，仅覆盖 anthropic.cacheControl
    const prevAnthropic = m.providerOptions?.anthropic;
    return {
      ...m,
      providerOptions: {
        ...m.providerOptions,
        anthropic: {
          ...(typeof prevAnthropic === 'object' && prevAnthropic !== null
            ? prevAnthropic
            : {}),
          cacheControl: { type: 'ephemeral' },
        },
      },
    } as T;
  });
}
