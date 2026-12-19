/**
 * 本地模型网关身份桥接（纯函数）
 *
 * 只做网关提供商标识到 IDE 身份预设的映射与模型匹配，不读取存储，
 * 便于单测；读取网关配置的封装在 providerIdentityGatewayBridge 中。
 */

import type {
  LocalModelGatewayConfig,
  LocalModelGatewayModelBinding,
} from '../../../../../shared/ide/localModelGateway';
import type { ProviderIdentitySettings } from './providerIdentityRuntime';

/**
 * 把网关的提供商标识映射为 IDE 身份预设配置
 * @param identity 网关提供商标识（opencode-go/claude-code/codex/default）
 * @returns IDE 身份配置；default 或未知返回 undefined（沿用全局）
 */
export function mapGatewayIdentityToIdentitySettings(
  identity: string | undefined,
): ProviderIdentitySettings | undefined {
  if (identity === 'opencode-go') {
    // info OpenCode Go 底层与 opencode 预设同口径：UA/x-opencode-session/流用量
    return { preset: 'opencode' };
  }
  if (identity === 'claude-code') {
    return { preset: 'claude-code' };
  }
  if (identity === 'codex') {
    return { preset: 'codex' };
  }
  return undefined;
}

/**
 * 收集一个模型条目的候选模型 id（用于匹配网关模型绑定）
 * @param entry 模型条目
 * @returns 小写候选 id 列表
 */
export function collectModelIdCandidates(entry: {
  id: string;
  requestName?: string;
  displayName?: string;
}): string[] {
  const tokens = new Set<string>();
  const add = (value: string | undefined): void => {
    const trimmed = typeof value === 'string' ? value.trim() : '';
    if (trimmed) {
      tokens.add(trimmed.toLowerCase());
    }
  };
  add(entry.requestName);
  add(entry.displayName);
  add(entry.id);
  const slash = entry.id.lastIndexOf('/');
  if (slash >= 0) {
    add(entry.id.slice(slash + 1));
  }
  return Array.from(tokens);
}

/**
 * 在一组网关配置中按模型 id 命中绑定并返回身份配置
 * @param candidates 候选模型 id（小写）
 * @param configs 网关配置列表
 * @returns IDE 身份配置；未命中返回 undefined
 */
export function pickGatewayIdentityForModel(
  candidates: string[],
  configs: LocalModelGatewayConfig[],
): ProviderIdentitySettings | undefined {
  const wanted = new Set(candidates.map((item) => item.toLowerCase()));
  for (const config of configs) {
    if (!config.enabled) {
      continue;
    }
    for (const provider of config.providers) {
      const models: LocalModelGatewayModelBinding[] = provider.models;
      for (const model of models) {
        if (!wanted.has(model.modelId.toLowerCase())) {
          continue;
        }
        const mapped = mapGatewayIdentityToIdentitySettings(model.providerIdentity);
        if (mapped) {
          return mapped;
        }
      }
    }
  }
  return undefined;
}
