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
 * prompt cache 是否启用（对齐 Async isAnthropicPromptCachingEnabled）：
 * env DISABLE_PROMPT_CACHING 真值（1/true/on/yes）时全局关闭——
 * 第三方 Anthropic 兼容网关不支持 cache_control 时可经此开关降级为普通请求
 */
export function isAnthropicPromptCachingEnabled(): boolean {
  const raw = (process.env.DISABLE_PROMPT_CACHING ?? '').trim().toLowerCase();
  return !['1', 'true', 'on', 'yes'].includes(raw);
}

/**
 * 消息序列挂 ephemeral cache 断点（浅拷贝，不改原数组）
 * stable-prefix 策略（对齐 Async anthropicPromptCache chooseMarkerIndex）：断点挂「易变尾部之前」
 * 的第二条非 assistant 消息——使断点前缀与上一轮写入的缓存条目重合，跨轮命中整段对话历史。
 * 旧实现挂尾部第一条非 assistant（本轮新 user 进入前缀），与上轮缓存边界错位，历史退化为全价 input。
 * assistant 消息不承载断点（Anthropic 侧会忽略）。
 */
export function applyAnthropicCacheBreakpoints<T extends CacheBreakpointMessage>(
  messages: T[],
): T[] {
  // info env 关闭：原样返回，不挂任何断点
  if (!isAnthropicPromptCachingEnabled()) {
    return messages;
  }
  // info stripExistingCacheControls（对齐 Async anthropicPromptCache）：先剥离全部既有标记再挂唯一断点，
  // 保证「恰好一条消息挂断点」不变量——任何路径带入的 cacheControl（缓存复用/回放/未来调用方）
  // 不会累积成多断点触发 provider 400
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
  // info 从尾向前收集非 assistant 消息位置：indexes[0]=本轮新 user/tool_result，indexes[1]=上轮边界
  const nonAssistantIndexes: number[] = [];
  for (let i = stripped.length - 1; i >= 0; i -= 1) {
    if (stripped[i].role !== 'assistant') {
      nonAssistantIndexes.push(i);
      if (nonAssistantIndexes.length >= 2) {
        break;
      }
    }
  }
  if (nonAssistantIndexes.length === 0) {
    return messages;
  }
  // info 两条以上：挂第二条（stable-prefix，前缀与上轮缓存重合）；仅一条（首轮）：挂它本身
  const target =
    nonAssistantIndexes.length >= 2
      ? nonAssistantIndexes[1]
      : nonAssistantIndexes[0];
  return stripped.map((m, idx) => {
    if (idx !== target) {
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
