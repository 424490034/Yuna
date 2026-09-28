/**
 * featureAgentModelResolution — Feature Agent（App/Desktop/Edge/Terminal/Wallpaper/System）
 * 共享模型解析层
 *
 * 为所有 createFeatureAgent 构建的 Agent 统一解析运行时配置：
 * OpenClaw 平台账户（resolveRuntimeConfigForAccount）优先，未命中时回退
 * IDE 本地 Provider（ideLocalProviderResolver，含 codex/claude/antigravity OAuth）；
 * 身份预设（providerIdentity）无条件应用，镜像 ideChatService 的身份头合并语义。
 */

import { app } from 'electron';
import { StoreStorageKey } from '../../../consts';
import type { AIAssistantRuntimeConfig } from '../core/types';
import { getAiRuntimeCore } from '../core/AiRuntimeCore';
import { resolveRuntimeConfigForAccount } from '../core/resolveAIAssistantRuntimeConfig';
import { ensureFreshIdeProviderToken } from '../ide/chat/providerTokenRefreshService';
import {
  buildIdeLocalProviderRuntimeConfig,
  findIdeModelEntryAndProvider,
  type IdeLocalModelSettingsSnapshot,
} from '../ide/chat/ideLocalProviderResolver';
import { readProviderIdentitySettings } from '../ide/chat/ideProviderIdentityStore';
import {
  buildProviderIdentityHeaders,
  resolveProviderIdentitySettings,
  resolveProviderIdentityWithOverride,
  type ProviderIdentitySettings,
} from '../ide/chat/providerIdentityRuntime';
import { getIdeYunaSettingsStore } from '../ide/chat/ideYunaSettingsStore';

/** Feature Agent 模型解析结果（config + 覆盖归并后的有效身份原始设置） */
export interface FeatureAgentModelResolution {
  config: AIAssistantRuntimeConfig;
  /** 有效身份原始设置（全局/每提供商覆盖归并后；双缺 undefined） */
  providerIdentity?: ProviderIdentitySettings;
}

/** 读取 IDE Yuna 设置快照 */
function readIdeSnapshot(): IdeLocalModelSettingsSnapshot | undefined {
  return getIdeYunaSettingsStore().get(
    StoreStorageKey.IdeYunaSettingsStore,
  ) as IdeLocalModelSettingsSnapshot | undefined;
}

/** 从覆盖层读取每提供商身份预设覆盖（非法形状返回 undefined） */
function readProviderIdentityOverride(
  snapshot: IdeLocalModelSettingsSnapshot | undefined,
  providerId: string,
): ProviderIdentitySettings | undefined {
  const overrides = snapshot?.models?.providerIdentityOverrides;
  if (!overrides || typeof overrides !== 'object' || Array.isArray(overrides)) {
    return undefined;
  }
  const raw = overrides[providerId];
  return raw && typeof raw === 'object' && !Array.isArray(raw)
    ? (raw as ProviderIdentitySettings)
    : undefined;
}

/**
 * 身份预设无条件应用（镜像 ideChatService.applyIdentityHeadersToResolution）：
 * 身份头在底层，账户/OAuth 自定义头覆盖同键；流式用量上报开关随身份预设。
 */
function applyIdentityToConfig(
  config: AIAssistantRuntimeConfig,
  global: ProviderIdentitySettings | undefined,
  override: ProviderIdentitySettings | undefined,
): FeatureAgentModelResolution {
  const effective = resolveProviderIdentityWithOverride(global, override);
  const identityHeaders = buildProviderIdentityHeaders(
    effective,
    app.getVersion(),
  );
  const streamIncludeUsage = resolveProviderIdentitySettings(
    effective,
  ).streamIncludeUsage;
  return {
    config: {
      ...config,
      headers: {
        ...identityHeaders,
        ...(config.headers ?? {}),
      },
      ...(streamIncludeUsage !== undefined ? { streamIncludeUsage } : {}),
    },
    ...(effective ? { providerIdentity: effective } : {}),
  };
}

/**
 * 解析 Feature Agent 运行时配置：
 * - 指定 modelId：平台账户优先；未命中 → 刷新 OAuth 凭证后回退 IDE 本地 Provider
 *   （须与条目 id 精确匹配）；仍失败返回 null
 * - 未指定 modelId：经 AiRuntimeCore 解析默认账户
 * 身份预设无论哪条路径均无条件应用。
 */
export async function resolveFeatureAgentRuntimeConfig(
  modelId: string | undefined,
): Promise<FeatureAgentModelResolution | null> {
  const global = readProviderIdentitySettings();
  if (modelId) {
    const cfg = await resolveRuntimeConfigForAccount(modelId);
    if (cfg) {
      const snapshot = readIdeSnapshot();
      const override = readProviderIdentityOverride(
        snapshot,
        `ocp-${cfg.accountId}`,
      );
      return applyIdentityToConfig(cfg, global, override);
    }
    await ensureFreshIdeProviderToken(modelId);
    const snapshot = readIdeSnapshot();
    const found = findIdeModelEntryAndProvider(snapshot, modelId);
    if (!found || found.entry.id !== modelId.trim()) {
      return null;
    }
    const resolution = buildIdeLocalProviderRuntimeConfig(
      found.entry,
      found.provider,
    );
    if (!resolution) {
      return null;
    }
    const localOverride =
      resolution.providerIdentity ??
      readProviderIdentityOverride(snapshot, resolution.providerId);
    return applyIdentityToConfig(resolution.config, global, localOverride);
  }
  const cfg = await getAiRuntimeCore().resolveRuntimeConfig();
  const snapshot = readIdeSnapshot();
  const override = readProviderIdentityOverride(
    snapshot,
    `ocp-${cfg.accountId}`,
  );
  return applyIdentityToConfig(cfg, global, override);
}
