/**
 * prompt-cache 保留策略运行时设置读取
 *
 * 口径：
 * - provider 级读取 agent.cacheRetention；
 * - per-agent 覆盖读取 agent.cacheRetentionOverrides（稀疏精确名 map，null 清除）；
 * - 覆盖校验失败按未配置处理并告警一次，不阻断对话链路；
 * - 每次读取即时快照，设置改动下一轮生效。
 */

import { aiLogger } from '../../../logger';
import {
  isCacheRetentionSettingValue,
  resolveCacheRetentionSetting,
  resolvePromptCacheRetention,
  validateAgentCacheRetentionOverrides,
  type CacheRetentionSettingValue,
  type PromptCacheRetentionDecision,
} from '../../core/cacheRetentionConfigCore';
import { readIdeYunaAgentSettings } from './ideYunaSettingsStore';

/** 缓存保留运行时设置快照 */
export interface CacheRetentionRuntimeSettings {
  /** provider 级设置值（非法/未配置为 undefined） */
  provider: CacheRetentionSettingValue | undefined;
  /** per-agent 精确名覆盖 map */
  overrides: Record<string, CacheRetentionSettingValue>;
}

/** 覆盖配置非法告警是否已发出（避免日志风暴） */
let warnedInvalidOverrides = false;

/**
 * 读取缓存保留运行时设置。
 *
 * @returns provider 级设置与 per-agent 覆盖
 */
export function readCacheRetentionRuntimeSettings(): CacheRetentionRuntimeSettings {
  const agent = readIdeYunaAgentSettings();
  const provider = isCacheRetentionSettingValue(agent.cacheRetention)
    ? agent.cacheRetention
    : undefined;
  let overrides: Record<string, CacheRetentionSettingValue> = {};
  try {
    overrides = validateAgentCacheRetentionOverrides(agent.cacheRetentionOverrides);
  } catch (error) {
    if (!warnedInvalidOverrides) {
      warnedInvalidOverrides = true;
      aiLogger.warn(
        `[aiRuntime] cacheRetentionOverrides 配置无效，按未配置处理: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
  return { provider, overrides };
}

/**
 * 解析指定 agent 的生效 prompt cache 决策（精确名覆盖优先）。
 *
 * @param agentName 当前 agent 精确名（主代理缺省）
 * @returns prompt cache 决策
 */
export function resolveIdePromptCacheRetention(
  agentName?: string,
): PromptCacheRetentionDecision {
  const settings = readCacheRetentionRuntimeSettings();
  const setting = resolveCacheRetentionSetting({
    providerSetting: settings.provider,
    overrides: settings.overrides,
    ...(agentName ? { agentName } : {}),
  });
  return resolvePromptCacheRetention(setting);
}
