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
 * 尾部消息挂 ephemeral cache 断点（浅拷贝，不改原数组）
 * 从尾部向前找第一条非 assistant 消息（assistant 尾块在 Anthropic 侧不可缓存，会被忽略）
 */
export function applyAnthropicCacheBreakpoints<T extends CacheBreakpointMessage>(
  messages: T[],
): T[] {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i].role === 'assistant') {
      continue;
    }
    return messages.map((m, idx) => {
      if (idx !== i) {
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
  return messages;
}
