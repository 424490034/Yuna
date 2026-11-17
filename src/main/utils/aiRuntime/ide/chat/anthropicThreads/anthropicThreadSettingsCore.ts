/**
 * anthropicThreadSettingsCore — message-threads 设置解析
 *
 * 设置域：agent.anthropicMessageThreads（缺省关闭；关闭时请求体零改变）。
 */

import { StoreStorageKey } from '../../../../../consts';
import { getIdeYunaSettingsStore } from '../ideYunaSettingsStore';

/** 运行时开关解析结果 */
export interface AnthropicMessageThreadsConfig {
  /** 是否启用线程化请求 */
  enabled: boolean;
  /** 线程失效时是否重建（关闭则去线程化全量重发） */
  rebuildOnInvalid: boolean;
}

/** 缺省配置（关闭 + 允许重建） */
const DEFAULT_CONFIG: AnthropicMessageThreadsConfig = {
  enabled: false,
  rebuildOnInvalid: true,
};

/** 运行时传输开关覆盖（worker 线程使用主线程解析结果） */
export interface AnthropicMessageThreadsConfigOverrides {
  /** 是否启用线程化请求 */
  enabled: boolean;
  /** 线程失效时是否重建 */
  rebuildOnInvalid: boolean;
}

/** 解析入参（注入设置快照或运行时覆盖，测试可覆盖） */
export interface ResolveAnthropicMessageThreadsConfigInput {
  /** 设置快照（缺省读进程内 IDE 设置存储） */
  settingsRoot?: Record<string, unknown>;
  /** 运行时覆盖（优先于设置快照；worker 内不读设置存储） */
  overrides?: AnthropicMessageThreadsConfigOverrides;
}

/** 读取 IDE 设置快照（缺失或异常返回空对象） */
function readSettingsRoot(): Record<string, unknown> {
  try {
    const stored = getIdeYunaSettingsStore().get(StoreStorageKey.IdeYunaSettingsStore) as
      | Record<string, unknown>
      | undefined;
    if (!stored || typeof stored !== 'object' || Array.isArray(stored)) {
      return {};
    }
    return stored;
  } catch {
    return {};
  }
}

/**
 * 解析 agent.anthropicMessageThreads 设置域（非法值回退缺省）。
 * @param input 设置快照注入
 * @returns 线程开关与失效重建开关
 */
export function resolveAnthropicMessageThreadsConfig(
  input?: ResolveAnthropicMessageThreadsConfigInput,
): AnthropicMessageThreadsConfig {
  // info 运行时覆盖优先：worker 线程不读设置存储，直接消费主线程解析结果
  const overrides = input?.overrides;
  if (overrides) {
    return {
      enabled: overrides.enabled === true,
      rebuildOnInvalid: overrides.rebuildOnInvalid !== false,
    };
  }
  const root = input?.settingsRoot ?? readSettingsRoot();
  const agent = root.agent;
  if (!agent || typeof agent !== 'object' || Array.isArray(agent)) {
    return { ...DEFAULT_CONFIG };
  }
  const raw = (agent as Record<string, unknown>).anthropicMessageThreads;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_CONFIG };
  }
  const domain = raw as { enabled?: unknown; rebuildOnInvalid?: unknown };
  return {
    enabled: domain.enabled === true,
    rebuildOnInvalid: domain.rebuildOnInvalid !== false,
  };
}
