/**
 * anthropicCacheCore — Anthropic prompt cache 断点注入纯核心（洋葱圈 Core 层）
 * 参考 Yuna anthropicPromptCache 的断点策略：
 * - system 提示词整体可缓存（服务端 system 单块承载）
 * - 每轮请求恰在尾部消息挂断点（≤4 断点约束由 provider 校验兜底）
 * 实现细节按 ai-sdk 透传约定：消息级 providerOptions.anthropic.cacheControl。
 */
import { isDynamicTailToolName } from './toolDefinitionStabilityCore';

/** cache 断点消息形状（与 ai-sdk ModelMessage 的 role/content/providerOptions 子集兼容） */
export type CacheBreakpointMessage = {
  role: string;
  content: unknown;
  providerOptions?: Record<string, unknown>;
};

/** 已知注入信封前缀：只识别系统事件/步骤报告/旁注，避免把真实轮首 user 误判为注入 */
const INJECTED_USER_PREFIXES = [
  '<task-step-report',
  '<system-notice>',
  '<advisor-notes>',
] as const;

/** 提取消息正文中的文本片段（兼容字符串与多模态 part 数组） */
function readMessageTexts(content: unknown): string[] {
  if (typeof content === 'string') {
    return [content];
  }
  if (!Array.isArray(content)) {
    return [];
  }
  const texts: string[] = [];
  for (const part of content) {
    if (!part || typeof part !== 'object') {
      continue;
    }
    const text = (part as { text?: unknown }).text;
    if (typeof text === 'string') {
      texts.push(text);
    }
  }
  return texts;
}

/** 消息是否带已知注入信封前缀（步骤报告/后台结果/旁注） */
function isInjectedUserContent(content: unknown): boolean {
  return readMessageTexts(content).some((text) => {
    const trimmed = text.trimStart();
    return INJECTED_USER_PREFIXES.some((prefix) => trimmed.startsWith(prefix));
  });
}

/**
 * 解析尾部注入区起点：末条为 user，且其前一段是模型产出（assistant/tool）时，
 * 视为注入区（steering / 唤醒结果 / 步骤报告 / 旁注 / 重定向等追加的 user 消息）。
 * assistant 后的 user 仅在其携带已知注入信封时判定为注入，避免把真实轮首
 * user（上一轮以 assistant 收尾）误判为注入并改变断点集合。
 * 连续注入批次只看尾部连续 user 块，避免把更早的真实 user 轮次误判为注入。
 * @param messages 消息序列
 * @returns 尾部连续 user 块的起始下标；非注入形态返回 undefined
 */
export function resolveInjectionTailStart(
  messages: readonly CacheBreakpointMessage[],
): number | undefined {
  if (messages.length === 0 || messages[messages.length - 1].role !== 'user') {
    return undefined;
  }
  let start = messages.length - 1;
  while (start > 0 && messages[start - 1].role === 'user') {
    start -= 1;
  }
  const before = start > 0 ? messages[start - 1].role : undefined;
  if (before === 'tool') {
    return start;
  }
  if (before !== 'assistant') {
    return undefined;
  }
  for (let index = start; index < messages.length; index += 1) {
    if (isInjectedUserContent(messages[index].content)) {
      return start;
    }
  }
  return undefined;
}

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

/** prompt cache TTL 档位（short=默认 5m；long=1h，需端点支持 extended-cache-ttl） */
export type PromptCacheTtlMode = 'short' | 'long';

/** cache_control 形状（long 档带 ttl:1h） */
export type AnthropicCacheControl = { type: 'ephemeral'; ttl?: '1h' };

/**
 * 构造 cache_control（long 档带 ttl:1h）。1h 需端点支持 extended-cache-ttl；
 * 不支持时请求 400，由端点闩锁回退为 short。
 * @param ttlMode TTL 档位
 * @returns cache_control 对象
 */
export function buildCacheControl(ttlMode: PromptCacheTtlMode = 'short'): AnthropicCacheControl {
  return ttlMode === 'long' ? { type: 'ephemeral', ttl: '1h' } : { type: 'ephemeral' };
}

// info 端点级 cache_control 拒绝闩锁（按 endpoint key；学习到不支持后该端点退化为无断点）
const cacheControlRejectedEndpoints = new Set<string>();

/** 该端点是否已学习到拒绝 cache_control */
export function isCacheControlRejected(endpointKey: string): boolean {
  return cacheControlRejectedEndpoints.has(endpointKey);
}

/** 标记端点拒绝 cache_control（闩锁；后续该端点不再挂断点） */
export function markCacheControlRejected(endpointKey: string): void {
  if (endpointKey) cacheControlRejectedEndpoints.add(endpointKey);
}

/** 重置拒绝闩锁（测试用） */
export function resetCacheControlRejectionForTests(): void {
  cacheControlRejectedEndpoints.clear();
}

/**
 * 判定错误是否为 cache_control 相关拒绝（400 提及 cache_control / 扩展 TTL）。
 * @param error 抛出的错误
 * @returns 命中 true
 */
export function isCacheControlRejectionError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? '');
  return /cache_control|prompt\s*caching|extended-cache-ttl|ttl/i.test(message);
}

/**
 * 消息断点索引选择（纯函数，升序返回，至多 messageBudget 个；system/tool 断点由调用方另计）：
 * 优先级 1 尾部候选：最后一条非 assistant 消息（本轮新 user/tool_result，写入下轮缓存条目）；
 * 优先级 2 最新 decimation 锚点：第 interval 倍数的 user turn 起始消息（达标时入选，长会话稳定锚点）；
 * 优先级 3 stable-prefix 主断点：倒数第二条非 assistant（仅一条时取它本身）；
 *   尾部注入区形态（末条 user 且其前一段为 assistant/tool，steering/步骤报告/唤醒批次逐 step 重注入）下
 *   改为取注入区前最近的边界 user——该位置跨 step 不迁移，滚动命中链不因注入区迁移断裂。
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
  // info 尾部注入区形态判定：末条为 user、其前一段是模型产出（assistant/tool）。
  // info 覆盖 tool 后注入、步骤报告追加在 assistant 后、连续唤醒批次（中间无新 tool 结果）等形态
  const injectionStart = resolveInjectionTailStart(messages);
  // info 默认 stable-prefix：尾部前第二条非 assistant（仅一条时取它本身）
  const defaultStablePrefix = nonAssistant.length >= 2 ? nonAssistant[nonAssistant.length - 2] : tail;
  let injectionAnchor: number | undefined;
  if (injectionStart !== undefined) {
    // info 注入区不变量锚位：跳过注入区与其前 tool/assistant 连续段后的最近一条 user——
    // info 该位置在注入活跃期内不随工具结果追加或注入批次累加而移动，断点条目可跨 step 续命中；
    // info 默认候选（本 step 新到达的工具结果/注入消息）必然没有既有条目可命中
    let cursor = injectionStart - 1;
    while (cursor >= 0 && (messages[cursor].role === 'tool' || messages[cursor].role === 'assistant')) {
      cursor -= 1;
    }
    if (cursor >= 0 && messages[cursor].role === 'user') {
      injectionAnchor = cursor;
    }
  }
  // info 最新 decimation 锚点：已达标 turn 数（向下取整到 interval 倍数）对应的最新一个起始消息
  const reached = userTurnStarts.length - (userTurnStarts.length % interval);
  const anchor = reached >= interval ? userTurnStarts[reached - 1] : undefined;
  // info 候选：尾 > decimation 锚点 > 注入区不变量锚位 > 默认 stable-prefix；
  // info 注入形态同时保留注入锚位与默认前缀，避免真实当前轮 user 或既有锚点被挤出
  const candidates =
    injectionAnchor !== undefined
      ? [tail, anchor, injectionAnchor, defaultStablePrefix]
      : [tail, anchor, defaultStablePrefix];
  // info 按优先级去重取前 budget 个后升序
  const picked: number[] = [];
  for (const idx of candidates) {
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
 * @param ttlMode TTL 档位
 * @param order 可选 wire 序（缺省取 record 键序；传入后保证锚点与真实发送序一致）
 */
export function markLastToolCacheBreakpoint<T extends Record<string, unknown>>(
  tools: T,
  enabled: boolean,
  ttlMode: PromptCacheTtlMode = 'short',
  order?: readonly string[],
): T {
  const names = (order ? order.filter((name) => name in tools) : Object.keys(tools));
  if (!enabled || names.length === 0) {
    return tools;
  }
  // info 断点锚定最后一个「静态」工具：动态 MCP 尾部集合随连接/发现抖动会挪动断点，
  // info 令工具前缀缓存整段失效；跳过动态尾部工具可让静态头部稳定命中。
  let lastName = '';
  for (let i = names.length - 1; i >= 0; i -= 1) {
    if (!isDynamicTailToolName(names[i])) {
      lastName = names[i];
      break;
    }
  }
  // info 全为动态工具时回退最后一个（无法锚定静态段）
  if (!lastName) {
    lastName = names[names.length - 1];
  }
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
          cacheControl: buildCacheControl(ttlMode),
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
  opts?: { decimationInterval?: number; messageBudget?: number; ttlMode?: PromptCacheTtlMode },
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
          cacheControl: buildCacheControl(opts?.ttlMode ?? 'short'),
        },
      },
    } as T;
  });
}

/**
 * cacheSystem 文本形态归一化：
 * Anthropic prompt cache 开启时 cacheSystem 为 system blocks 数组（每块承载一段正文），
 * 关闭时为普通字符串。前缀指纹哈希与请求快照 dump 等诊断路径只接受字符串——
 * 把数组直接喂给 hash.update 会被 Node 以 ERR_INVALID_ARG_TYPE 拒绝
 * （Received an instance of Array），此函数是这些路径的统一入口。
 */
export function renderCacheSystemText(
  cacheSystem: string | readonly CacheBreakpointMessage[],
): string {
  if (typeof cacheSystem === 'string') {
    return cacheSystem;
  }
  return cacheSystem
    .map((block) => (typeof block.content === 'string' ? block.content : ''))
    .filter((text) => text.length > 0)
    .join('\n\n');
}
