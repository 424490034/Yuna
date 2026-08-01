// info Anthropic 缓存设置
// info 与 cherry-studio 的 src/shared/ai/anthropicCache.ts 对齐
// info 定义 Anthropic 缓存控制参数和解析逻辑

// info Anthropic 缓存默认 token 阈值
export const ANTHROPIC_CACHE_DEFAULT_TOKEN_THRESHOLD = 1024;
// info Anthropic 缓存默认最近 N 条消息
export const ANTHROPIC_CACHE_DEFAULT_LAST_N_MESSAGES = 2;

// info 有效的 Anthropic 缓存设置
export interface EffectiveAnthropicCacheSettings {
  enabled: boolean;
  tokenThreshold: number;
  cacheSystemMessage: boolean;
  cacheLastNMessages: number;
}

// info Provider 最小接口定义（内联以避免跨进程依赖）
interface ProviderCacheSettings {
  settings?: {
    cacheControl?: {
      enabled?: boolean;
      tokenThreshold?: number;
      cacheSystemMessage?: boolean;
      cacheLastNMessages?: number;
    };
  };
}

// info 解析 Anthropic 缓存设置
export function resolveAnthropicCacheSettings(provider: ProviderCacheSettings): EffectiveAnthropicCacheSettings {
  const settings = provider.settings?.cacheControl;
  const tokenThreshold = settings?.tokenThreshold ?? ANTHROPIC_CACHE_DEFAULT_TOKEN_THRESHOLD;

  return {
    // info v1 使用 tokenThreshold: 0 作为关闭开关
    enabled: settings?.enabled !== false && tokenThreshold > 0,
    tokenThreshold,
    cacheSystemMessage: settings?.cacheSystemMessage ?? true,
    cacheLastNMessages: settings?.cacheLastNMessages ?? ANTHROPIC_CACHE_DEFAULT_LAST_N_MESSAGES,
  };
}