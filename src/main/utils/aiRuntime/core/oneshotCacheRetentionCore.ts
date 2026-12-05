/**
 * 一次性模型调用缓存保留策略纯核心
 *
 * 口径：
 * - 记忆类一次性调用（选择/抽取/巩固/重写/蒸馏）不写提示缓存，避免为不会被复用的
 *   前缀支付缓存写入溢价；
 * - 仅当 provider 存在真实的关闭开关时才注入 cacheRetention none，其余原样返回、不伪造；
 * - 主会话调用不经过本函数，缓存行为保持不变。
 */

import type { AIAssistantRuntimeConfig } from './types';
import { isSessionAffinityProvider } from './sessionAffinityCore';

/** 一次性调用使用的缓存保留策略（关闭写缓存） */
export const ONESHOT_CACHE_RETENTION = 'none' as const;

/** 一次性调用缓存策略解析结果 */
export interface OneshotCacheRetentionResolution {
  /** 一次性调用应使用的模型配置（不支持时为原配置引用） */
  config: AIAssistantRuntimeConfig;
  /** provider 是否存在真实的关闭提示缓存写开关 */
  supported: boolean;
  /** 不支持原因（支持时缺省） */
  unsupportedReason?: string;
}

/** 不支持关闭缓存的原因（自动缓存或未暴露缓存标记的 provider） */
const UNSUPPORTED_REASON = 'provider 无关闭提示缓存写的真实开关，保持原配置不伪造';

/**
 * 判断 provider 是否存在真实的关闭提示缓存写开关：
 * - 会话亲和类端点（前缀缓存按 worker 亲和）：cacheRetention none 会抑制 x-session-id；
 * - Anthropic 消息协议：一次性调用从不注入 cache_control，本身就处于不写缓存状态。
 * OpenAI/Google 等自动缓存协议不提供关闭开关，不纳入支持范围。
 * @param config 运行时配置
 * @returns 是否支持关闭写缓存
 */
export function supportsOneshotCacheRetention(
  config: AIAssistantRuntimeConfig,
): boolean {
  if (
    isSessionAffinityProvider({
      vendorId: config.vendorId,
      baseUrl: config.baseUrl,
    })
  ) {
    return true;
  }
  return config.apiProtocol === 'anthropic-messages';
}

/**
 * 解析一次性调用缓存保留策略：
 * 支持时返回带 cacheRetention none 的配置副本，不支持时原样返回并记录原因。
 * @param config 运行时配置
 * @returns 解析结果
 */
export function resolveOneshotCacheRetention(
  config: AIAssistantRuntimeConfig,
): OneshotCacheRetentionResolution {
  if (!supportsOneshotCacheRetention(config)) {
    return {
      config,
      supported: false,
      unsupportedReason: UNSUPPORTED_REASON,
    };
  }
  return {
    config: { ...config, cacheRetention: ONESHOT_CACHE_RETENTION },
    supported: true,
  };
}

/**
 * 构造一次性调用模型配置（便捷入口）：支持时关闭写缓存，否则原样返回。
 * @param config 运行时配置
 * @returns 一次性调用应使用的配置
 */
export function buildOneshotModelConfig(
  config: AIAssistantRuntimeConfig,
): AIAssistantRuntimeConfig {
  return resolveOneshotCacheRetention(config).config;
}
