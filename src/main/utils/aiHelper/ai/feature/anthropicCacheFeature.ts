// info Anthropic 缓存控制 Feature
// info  src/main/ai/runtime/aiSdk/params/features/anthropicCache.ts
// info 为 Anthropic 消息添加 providerOptions.anthropic.cacheControl 标记
// info 启用前缀 KV 缓存重用，支持缓存系统消息和最后 N 条消息

import type { AiPlugin } from '../../aiCore/core/plugins/types';
import { ENDPOINT_TYPE } from '../provider/endpoint';

import type { RequestFeature } from './RequestFeature';

// info 缓存 Provider Options 常量
const CACHE_PROVIDER_OPTIONS = {
  anthropic: { cacheControl: { type: 'ephemeral' } },
};

// info 估算消息内容 token 数（简化版：按字符数估算）
function estimateContentTokens(content: unknown): number {
  if (typeof content === 'string') {
    // info 粗略估算：每 4 个字符约等于 1 个 token
    return Math.ceil(content.length / 4);
  }
  if (Array.isArray(content)) {
    return (content as Array<Record<string, unknown>>).reduce((acc, part) => {
      if (part.type === 'text' && typeof part.text === 'string') {
        return acc + Math.ceil((part.text as string).length / 4);
      }
      return acc;
    }, 0);
  }
  return 0;
}

// info 创建 Anthropic 缓存插件
function createAnthropicCachePlugin(
  provider: Record<string, unknown>,
): AiPlugin {
  return {
    name: 'anthropic-cache',
    enforce: 'pre',

    // info 转换参数：为符合条件的消息添加缓存控制标记
    transformParams: (params: unknown, _context: unknown): unknown => {
      const p = params as Record<string, unknown>;
      const settings = (provider?.settings as Record<string, unknown>) ?? {};
      const cacheControl = settings?.cacheControl as
        Record<string, unknown> | undefined;

      if (!cacheControl?.enabled || !cacheControl?.tokenThreshold) return p;
      if (!Array.isArray(p.prompt) || p.prompt.length === 0) return p;

      const tokenThreshold = cacheControl.tokenThreshold as number;
      const cacheSystemMessage = Boolean(
        cacheControl.cacheSystemMessage ?? true,
      );
      const cacheLastNMessages =
        (cacheControl.cacheLastNMessages as number) ?? 0;

      const messages = [...(p.prompt as Array<Record<string, unknown>>)];
      let cachedCount = 0;

      // info 缓存系统消息
      if (cacheSystemMessage) {
        for (let i = 0; i < messages.length; i++) {
          const msg = messages[i];
          if (
            msg.role === 'system' &&
            estimateContentTokens(msg.content) >= tokenThreshold
          ) {
            messages[i] = { ...msg, providerOptions: CACHE_PROVIDER_OPTIONS };
            break;
          }
        }
      }

      // info 缓存最后 N 条消息
      if (cacheLastNMessages > 0) {
        const cumsumTokens: number[] = [];
        let tokenSum = 0;
        for (let i = 0; i < messages.length; i++) {
          tokenSum += estimateContentTokens(messages[i].content);
          cumsumTokens.push(tokenSum);
        }

        for (
          let i = messages.length - 1;
          i >= 0 && cachedCount < cacheLastNMessages;
          i--
        ) {
          const msg = messages[i];
          if (msg.role === 'system' || cumsumTokens[i] < Number(tokenThreshold))
            continue;
          const content = msg.content as Array<Record<string, unknown>>;
          if (!Array.isArray(content) || content.length === 0) continue;

          const newContent = [...content];
          const lastIndex = newContent.length - 1;
          newContent[lastIndex] = {
            ...newContent[lastIndex],
            providerOptions: CACHE_PROVIDER_OPTIONS,
          };
          messages[i] = { ...msg, content: newContent };
          cachedCount++;
        }
      }

      return { ...p, prompt: messages };
    },
  } as AiPlugin;
}

// info Anthropic 缓存 Feature
export const anthropicCacheFeature: RequestFeature = {
  name: 'anthropic-cache',
  applies: (scope) => {
    if (scope.endpointType !== ENDPOINT_TYPE.ANTHROPIC_MESSAGES) return false;
    const settings = scope.provider?.cacheControl as
      Record<string, unknown> | undefined;
    if (!settings || !settings.enabled) return false;
    const tokenThreshold = settings.tokenThreshold as number | undefined;
    return Boolean(tokenThreshold);
  },
  contributeModelAdapters: (scope) => [
    createAnthropicCachePlugin(scope.provider),
  ],
};
