import { AIControlModel } from '../../nodeServer/store/ai/control';
import { getProviderSecret } from '../../openclaw/services/secrets/secret-store';
import { getProviderDefinition } from '../../openclaw/shared/providers/registry';
import { getProviderService } from '../../openclaw/services/providers/provider-service';
import { getOpenClawProviderKeyForType } from '../../openclaw/utils/provider-keys';
import { getProviderApiKeyFromOpenClaw } from '../../openclaw/utils/openclaw-auth';
import { aiLogger } from '../../logger';
import {
  AiRuntimeError,
  type AIAssistantRuntimeConfig,
} from './types';
import { parseModelRef, findProviderAccount, findProviderSiblingAccounts } from './providerResolver';
// info 轮转池策略：白名单过滤（opt-in，未声明零变化）+ 池日志 key 脱敏
import {
  filterRotationAccountsByAllowlist,
  parseRotationKeyAllowlist,
} from './accountPoolPolicy';
import { normalizeZhipuBaseUrl } from './zhipuTransport';
// info provider 级策略：停用账户不参与选 key 与鉴权池轮转
import { assertProviderEnabled, isProviderEnabled } from './providerPolicyCore';
import { resolveModelCapabilities, prewarmModelCache } from './modelCapabilities';
import { resolveRuntimeEndpointType } from './endpointTypeResolveCore';
import { overrideContextWindowCaps } from './userContextWindowOverride';
import type { WireCompatAxes } from '../compat/requestCompatPolicyCore';

/** 账户 metadata 声明的兼容轴（脚本化配置入口，缺省空对象保持零漂移） */
function resolveAccountWireCompatAxes(metadata: {
  base64SkipThoughtSignature?: boolean;
  googleOmitSampling?: boolean;
  googlePinMaxOutputTokens?: boolean;
  googleNativeReplay?: boolean;
  thinkingCapability?: unknown;
} | undefined): WireCompatAxes {
  if (!metadata) {
    return {};
  }
  return {
    ...(metadata.base64SkipThoughtSignature === true
      ? { base64SkipThoughtSignature: true }
      : {}),
    ...(metadata.googleOmitSampling === true ? { googleOmitSampling: true } : {}),
    ...(metadata.googlePinMaxOutputTokens === true
      ? { googlePinMaxOutputTokens: true }
      : {}),
    ...(metadata.googleNativeReplay === true ? { googleNativeReplay: true } : {}),
    // info 学习到的关思考双向能力随账户元数据持久，请求装配侧按结构校验后消费
    ...(metadata.thinkingCapability !== undefined
      ? { thinkingCapability: metadata.thinkingCapability }
      : {}),
  };
}

// info 读取账户有效 API Key：electron-store（账户 id）优先，miss 时回退 openclaw auth-profiles（runtime key）
// info 与 listAccountsWithKeyInfo 的 hasKey 判定保持一致，避免 UI 显示已配置但运行时读不到
export async function resolveAccountApiKey(accountId: string, vendorId: string): Promise<string> {
  const secret = await getProviderSecret(accountId);
  if (secret?.type === 'api_key' && secret.apiKey) {
    return secret.apiKey;
  }
  if (secret?.type === 'oauth' && secret.accessToken) {
    return secret.accessToken;
  }
  if (secret?.type === 'local' && secret.apiKey) {
    return secret.apiKey;
  }
  // info electron-store miss → 回退 openclaw auth-profiles（openclaw.json key 可能与账户 id 不一致）
  const runtimeKey = getOpenClawProviderKeyForType(vendorId, accountId);
  return (await getProviderApiKeyFromOpenClaw(runtimeKey)) ?? '';
}

/**
 * 收集同端点兄弟账户的 API Key（鉴权池候选）
 *
 * @param providerKey provider 运行时 key
 * @param primaryAccountId 当前账户 id
 * @param primaryKey 当前账户 API Key
 * @returns 候选 Key 列表（去重且首位为当前 Key）；仅一个时返回 undefined
 */
async function resolveSiblingApiKeys(
  providerKey: string,
  primaryAccountId: string,
  primaryKey: string,
): Promise<string[] | undefined> {
  try {
    const siblings = await findProviderSiblingAccounts(providerKey);
    if (siblings.length <= 1) {
      return undefined;
    }
    // info 轮转白名单（opt-in）：主账户 metadata 显式声明时，仅白名单内账户参与轮转；
    // info 未声明零变化；非法配置视为未声明并告警（校验一次，避免坏配置扩大故障面）
    const primary = siblings.find((sibling) => sibling.id === primaryAccountId);
    const { allowlist, invalidReason } = parseRotationKeyAllowlist(primary?.metadata);
    if (invalidReason) {
      aiLogger.warn(`[aiRuntime] 轮转白名单配置无效，按未声明处理: ${invalidReason}`);
    }
    const { kept, excluded } = filterRotationAccountsByAllowlist(siblings, allowlist);
    if (excluded.length > 0) {
      aiLogger.info(
        `[aiRuntime] 轮转白名单过滤: provider=${providerKey} 排除 ${excluded.length} 个池外候选（${excluded
          .map((account) => account.id)
          .join(',')}）`,
      );
    }
    // info 停用账户不进鉴权池（主账户停用在上游断言阶段已拦截）
    const usable = kept.filter((sibling) => isProviderEnabled(sibling.id, [sibling.vendorId]));
    if (usable.length <= 1) {
      return undefined;
    }
    const keys = await Promise.all(
      usable.map(async (sibling) => {
        if (sibling.id === primaryAccountId) {
          return primaryKey;
        }
        return resolveAccountApiKey(sibling.id, sibling.vendorId);
      }),
    );
    const unique = [
      ...new Set(keys.map((key) => key.trim()).filter((key) => key.length > 0)),
    ];
    return unique.length > 1 ? unique : undefined;
  } catch {
    // info 候选收集失败不影响主流程（单 Key 模式）
    return undefined;
  }
}

// info 解析安全的 baseUrl
// info 对智谱按模型族自动选择标准端点或 coding 端点，其他厂商保持原样
function resolveSafeBaseUrl(
  accountBaseUrl: string | undefined,
  definitionBaseUrl: string | undefined,
  resolvedModelId: string,
  vendorId?: string,
): string {
  return normalizeZhipuBaseUrl({
    vendorId,
    modelId: resolvedModelId,
    accountBaseUrl,
    defaultBaseUrl: definitionBaseUrl,
  });
}

// info 获取默认的 apiProtocol，优先使用账户配置，其次使用 ProviderDefinition 默认值
function resolveApiProtocol(
  accountApiProtocol: string | undefined,
  vendorId: string,
): AIAssistantRuntimeConfig['apiProtocol'] {
  if (
    accountApiProtocol === 'openai-completions' ||
    accountApiProtocol === 'openai-responses' ||
    accountApiProtocol === 'anthropic-messages' ||
    accountApiProtocol === 'google-gemini'
  ) {
    return accountApiProtocol;
  }

  const definition = getProviderDefinition(vendorId);
  const defaultProtocol = definition?.providerConfig?.api;

  if (
    defaultProtocol === 'openai-completions' ||
    defaultProtocol === 'openai-responses' ||
    defaultProtocol === 'anthropic-messages' ||
    defaultProtocol === 'google-gemini'
  ) {
    return defaultProtocol;
  }

  // info 默认回退到 OpenAI 兼容协议
  return 'openai-completions';
}

/**
 * @deprecated AIControl 全局配置已废弃。此函数仅作为 aiAssistantModelRef 未设置时的兜底回退。
 * 正常路径应通过 resolveRuntimeConfigForAccount(accountId) 根据输入框选择的模型匹配 Provider。
 * 遗留配置默认指向 deepseek 官方端点 + deepseek-v3.2，与用户实际选择可能不一致。
 */
// info 从 OpenClaw Provider 配置层解析 AI 助手运行时配置
// info 优先使用 aiAssistantModelRef 指向的 Provider 配置，
// info 若未配置则回退到旧的 AIControl 配置（aiUrl/apiKey/modelId）
export async function resolveAIAssistantRuntimeConfig(): Promise<AIAssistantRuntimeConfig> {
  const aiControl = AIControlModel.query();
  const modelRef = (aiControl.aiAssistantModelRef || '').trim();

  // info 未配置 aiAssistantModelRef → 优先解析默认 provider 账户（用户实际配置）
  // info 避免回退到废弃的 legacy 字段（AICONTROLSTORE.modelId=deepseek-v3.2 + aiHelperUrl），
  // info 否则所有未传 runtimeConfigOverride 的路径（Edge/续轮/全局默认）都会用到错配的 model+endpoint
  if (!modelRef) {
    try {
      const accounts = await getProviderService().listAccounts();
      const defaultAccount =
        accounts.find((a) => a.isDefault && a.enabled) ??
        accounts.find((a) => a.enabled) ??
        accounts[0];
      if (defaultAccount) {
        const defaultConfig = await resolveRuntimeConfigForAccount(defaultAccount.id);
        if (defaultConfig) {
          aiLogger.info(
            `[aiRuntime] aiAssistantModelRef 未设置，使用默认 provider 账户: ${defaultAccount.label || defaultAccount.id}`,
          );
          return defaultConfig;
        }
      }
    } catch (err) {
      aiLogger.warn(
        `[aiRuntime] 解析默认 provider 账户失败: ${err instanceof Error ? err.message : String(err)}`,
      );
    }

    aiLogger.warn(
      '[aiRuntime] 无可用 provider 账户，回退到 legacy AIControl config (DEPRECATED)',
    );

    const aiUrl = (aiControl.aiHelperUrl?.trim() ||
      aiControl.aiUrl ||
      '').replace(/\/+$/, '');
    const apiKey =
      aiControl.aiHelperApiKey?.trim() || aiControl.apiKey || '';
    const modelId = aiControl.modelId || '';

    if (!aiUrl || !apiKey) {
      throw new AiRuntimeError(
        'AIRUNTIME_PROVIDER_NOT_READY',
        '未配置 AI 模型，请前往设置页配置',
      );
    }

    if (!modelId) {
      throw new AiRuntimeError(
        'AIRUNTIME_MODEL_NOT_READY',
        '未选择 AI 模型，请前往设置页选择模型',
      );
    }

    return {
      providerKey: 'legacy',
      accountId: 'legacy',
      vendorId: 'custom',
      modelId,
      modelRef: `legacy/${modelId}`,
      // info 检测 URL 是否已包含 API 版本路径（如 /v1、/v3、/v4），避免双重追加
      baseUrl: /\/v\d+(\/|$)/.test(aiUrl) ? aiUrl : `${aiUrl}/v1`,
      apiKey,
      apiProtocol: 'openai-completions',
      // info legacy 路径无账户信息，视觉能力未知 → 默认关闭（纯文本安全，避免误发 image_url 触发 400）
      // info 上下文窗口：用户在 IDE 设置中的显式配置优先于模式规则推断
      capabilities: {
        ...resolveModelCapabilities(modelId, 'custom', 'openai-completions'),
        ...overrideContextWindowCaps(`legacy/${modelId}`, modelId),
        supportsVision: false,
      },
    };
  }

  // info 解析 modelRef 获取 providerKey 和 modelId
  const parsed = parseModelRef(modelRef);
  if (!parsed) {
    throw new AiRuntimeError(
      'AIRUNTIME_CONFIG_INVALID',
      `模型引用格式无效: "${modelRef}"，应为 "providerKey/modelId"`,
    );
  }

  const { providerKey, modelId } = parsed;

  // info 查找匹配的 Provider 账户
  const account = await findProviderAccount(providerKey);
  if (!account) {
    throw new AiRuntimeError(
      'AIRUNTIME_PROVIDER_NOT_READY',
      `未找到 Provider "${providerKey}"，请检查 OpenClaw 配置`,
    );
  }

  // info 选 key 前统一策略断言：停用 provider 直接返回可读原因
  assertProviderEnabled(account.id, [providerKey, account.vendorId]);
  // info 获取 API Key（store 优先，miss 时回退 openclaw auth-profiles）
  const apiKey = await resolveAccountApiKey(account.id, account.vendorId);
  if (!apiKey) {
    throw new AiRuntimeError(
      'AIRUNTIME_PROVIDER_NOT_READY',
      `Provider "${account.label || providerKey}" 未配置 API Key`,
    );
  }
  // info 鉴权池候选：同端点兄弟账户的 Key（首个为当前账户）
  const apiKeys = await resolveSiblingApiKeys(providerKey, account.id, apiKey);

  // info 解析 baseUrl：优先使用账户配置，其次使用 ProviderDefinition 默认值
  const definition = getProviderDefinition(account.vendorId);

  // info 先提取纯模型名，用于判断 baseUrl 兼容性
  const resolvedModelId = (() => {
    const raw = account.model?.trim();
    if (raw) {
      const idx = raw.lastIndexOf('/');
      return idx >= 0 ? raw.slice(idx + 1) : raw;
    }
    return modelId;
  })();

  const baseUrl = resolveSafeBaseUrl(
    account.baseUrl,
    definition?.providerConfig?.baseUrl,
    resolvedModelId,
    account.vendorId,
  );

  // info 解析 apiProtocol
  const apiProtocol = resolveApiProtocol(
    account.apiProtocol,
    account.vendorId,
  );

  // info 如果 baseUrl 为空且 apiProtocol 为 google-gemini，允许空 baseUrl（Google SDK 自带默认地址）
  if (!baseUrl && apiProtocol !== 'google-gemini') {
    throw new AiRuntimeError(
      'AIRUNTIME_CONFIG_INVALID',
      `Provider "${account.label || providerKey}" 未配置 API 地址`,
    );
  }

  aiLogger.info(
    `[aiRuntime] Resolved runtime config: providerKey=${providerKey}, modelId=${modelId}, apiProtocol=${apiProtocol}`,
  );

  // info 后台预热 OpenRouter 模型能力缓存（非阻塞，不影响当前请求）
  prewarmModelCache(account.vendorId, baseUrl, apiKey).catch((err) => {
    aiLogger.warn('[aiRuntime] OpenRouter 模型缓存预热失败', String(err));
  });

  // info 端点类型：显式声明优先，其次 GET-only 指纹探测（缓存 7d/1d），未探测出保持零漂移
  const endpointType = await resolveRuntimeEndpointType({
    providerKey,
    vendorId: account.vendorId,
    baseUrl,
    apiProtocol,
    explicitType: account.metadata?.endpointType,
    headers: account.headers,
    isKnownProvider: (id) => getProviderDefinition(id) !== undefined,
  });

  return {
    providerKey,
    accountId: account.id,
    vendorId: account.vendorId,
    modelId: resolvedModelId,
    modelRef: `${providerKey}/${resolvedModelId}`,
    baseUrl,
    apiKey,
    ...(apiKeys ? { apiKeys } : {}),
    // info 主 Key 回收（opt-in）：账户声明开启时透传给鉴权轮转层
    ...(account.metadata?.rotationReclaimPrimaryKey === true
      ? { rotationReclaimPrimaryKey: true }
      : {}),
    apiProtocol,
    headers: account.headers,
    proxyUrl: account.proxyUrl,
    // info 端点类型（opt-in；缺省不写入，能力位不受影响）
    ...(endpointType ? { endpointType } : {}),
    // info Anthropic 接口版本覆盖（opt-in；未配置缺省 2023-06-01 零行为变化）
    ...(account.anthropicApiVersion ? { anthropicApiVersion: account.anthropicApiVersion } : {}),
    // info 压缩专用端点/模型覆盖（opt-in，缺省关闭）
    ...(account.remoteCompaction ? { remoteCompaction: account.remoteCompaction } : {}),
    // info 视觉能力以账户「多模态」开关为准（默认关闭），覆盖模式匹配的不可靠推断
    // info 上下文窗口：用户在 IDE 设置中的显式配置优先于模式规则推断（中转自定义模型的可信来源）
    capabilities: {
      ...resolveModelCapabilities(
        resolvedModelId,
        account.vendorId,
        apiProtocol,
        resolveAccountWireCompatAxes(account.metadata),
        endpointType,
      ),
      ...overrideContextWindowCaps(`${providerKey}/${resolvedModelId}`, resolvedModelId),
      supportsVision: account.metadata?.enableVision === true,
    },
  };
}

// info 根据账户 ID、模型名或 modelRef 解析运行时配置（用于按请求指定模型）
// info 与 resolveAIAssistantRuntimeConfig 不同，此函数通过 accountId/model/modelRef 查找，
// info 不依赖全局 AIControl 的 aiAssistantModelRef 设置
export async function resolveRuntimeConfigForAccount(
  input: string,
): Promise<AIAssistantRuntimeConfig | null> {
  const accounts = await getProviderService().listAccounts();

  // info 匹配规则（按优先级）：
  // info 1) account.id 精确匹配
  // info 2) account.model 精确匹配
  // info 3) account.model（modelRef 格式）的后半部分匹配
  // info 4) customModels 精确匹配（用户从多模型列表中选择的模型）
  // info 5) modelRef 格式解析（如 "zai/glm-5v-turbo" → providerKey=zai, modelId=glm-5v-turbo）
  let resolvedAccount: typeof accounts[number] | undefined;
  let resolvedModelId: string | undefined;

  // info 1-3) 按 accountId/model 匹配
  resolvedAccount =
    accounts.find((a) => a.id === input) ||
    accounts.find((a) => a.model === input) ||
    accounts.find((a) => {
      if (!a.model) return false;
      const idx = a.model.lastIndexOf('/');
      return idx >= 0 && a.model.slice(idx + 1) === input;
    });

  // info 4) customModels 匹配
  if (!resolvedAccount) {
    for (const a of accounts) {
      if (a.metadata?.customModels?.includes(input)) {
        resolvedAccount = a;
        resolvedModelId = input;
        break;
      }
    }
  }

  // info 5) modelRef 格式解析（如 "zai/glm-5v-turbo"）
  if (!resolvedAccount) {
    const parsed = parseModelRef(input);
    if (parsed) {
      const account = await findProviderAccount(parsed.providerKey);
      if (account) {
        resolvedAccount = account;
        // info B-P2-6: modelRef 已显式携带 modelId（如 zai/glm-5v-turbo），
        // info 直接采用，无需 customModels 二次判定（此前恒等三元为死代码）
        resolvedModelId = parsed.modelId;
      }
    }
  }

  const account = resolvedAccount;
  if (!account) {
    aiLogger.warn(
      `[aiRuntime] Account not found for input: "${input}"`,
    );
    return null;
  }

  // info 选 key 前统一策略断言：停用 provider 不允许解析运行时配置
  assertProviderEnabled(account.id, [account.vendorId]);
  // info 获取 API Key（store 优先，miss 时回退 openclaw auth-profiles）
  const apiKey = await resolveAccountApiKey(account.id, account.vendorId);
  if (!apiKey) {
    aiLogger.warn(
      `[aiRuntime] Account "${account.label || input}" has no API key configured`,
    );
    return null;
  }

  // info 解析 baseUrl
  const definition = getProviderDefinition(account.vendorId);

  // info 提取纯模型名：优先使用解析到的 resolvedModelId，其次从 account.model 提取
  const rawModel = resolvedModelId?.trim() || account.model?.trim() || '';
  const modelId = (() => {
    if (rawModel) {
      const idx = rawModel.lastIndexOf('/');
      return idx >= 0 ? rawModel.slice(idx + 1) : rawModel;
    }
    return definition?.providerConfig?.models?.[0]?.id || '';
  })();

  if (!modelId) {
    aiLogger.warn(
      `[aiRuntime] Account "${account.label || account.id}" has no model configured`,
    );
    return null;
  }

  const baseUrl = resolveSafeBaseUrl(
    account.baseUrl,
    definition?.providerConfig?.baseUrl,
    modelId,
    account.vendorId,
  );

  // info 解析 apiProtocol
  const apiProtocol = resolveApiProtocol(
    account.apiProtocol,
    account.vendorId,
  );

  // info 解析 providerKey
  const providerKey = getOpenClawProviderKeyForType(
    account.vendorId,
    account.id,
  );
  // info 鉴权池候选：同端点兄弟账户的 Key（首个为当前账户）
  const accountApiKeys = await resolveSiblingApiKeys(
    providerKey,
    account.id,
    apiKey,
  );

  aiLogger.info(
    `[aiRuntime] Resolved runtime config for account: accountId=${account.id}, ` +
      `modelId=${modelId}, apiProtocol=${apiProtocol}`,
  );

  // info 端点类型：显式声明优先，其次 GET-only 指纹探测（缓存 7d/1d），未探测出保持零漂移
  const endpointType = await resolveRuntimeEndpointType({
    providerKey,
    vendorId: account.vendorId,
    baseUrl,
    apiProtocol,
    explicitType: account.metadata?.endpointType,
    headers: account.headers,
    isKnownProvider: (id) => getProviderDefinition(id) !== undefined,
  });

  return {
    providerKey,
    accountId: account.id,
    vendorId: account.vendorId,
    modelId,
    modelRef: `${providerKey}/${modelId}`,
    baseUrl,
    apiKey,
    ...(accountApiKeys ? { apiKeys: accountApiKeys } : {}),
    // info 主 Key 回收（opt-in）：账户声明开启时透传给鉴权轮转层
    ...(account.metadata?.rotationReclaimPrimaryKey === true
      ? { rotationReclaimPrimaryKey: true }
      : {}),
    apiProtocol,
    headers: account.headers,
    proxyUrl: account.proxyUrl,
    // info 端点类型（opt-in；缺省不写入，能力位不受影响）
    ...(endpointType ? { endpointType } : {}),
    // info Anthropic 接口版本覆盖（opt-in；未配置缺省 2023-06-01 零行为变化）
    ...(account.anthropicApiVersion ? { anthropicApiVersion: account.anthropicApiVersion } : {}),
    // info 压缩专用端点/模型覆盖（opt-in，缺省关闭）
    ...(account.remoteCompaction ? { remoteCompaction: account.remoteCompaction } : {}),
    // info 视觉能力以账户「多模态」开关为准（默认关闭），覆盖模式匹配的不可靠推断
    // info 上下文窗口：用户在 IDE 设置中的显式配置优先于模式规则推断（中转自定义模型的可信来源）
    capabilities: {
      ...resolveModelCapabilities(
        modelId,
        account.vendorId,
        apiProtocol,
        resolveAccountWireCompatAxes(account.metadata),
        endpointType,
      ),
      ...overrideContextWindowCaps(`${providerKey}/${modelId}`, modelId),
      supportsVision: account.metadata?.enableVision === true,
    },
  };
}

// info 检查是否有可用的 AI Provider 配置（用于判断是否显示配置引导）
export function hasAiProviderConfig(): boolean {
  const aiControl = AIControlModel.query();
  const modelRef = (aiControl.aiAssistantModelRef || '').trim();

  if (modelRef) {
    return true;
  }

  // info 回退检查旧配置
  const aiUrl =
    aiControl.aiHelperUrl?.trim() || aiControl.aiUrl || '';
  const apiKey =
    aiControl.aiHelperApiKey?.trim() || aiControl.apiKey || '';

  return Boolean(aiUrl && apiKey);
}
