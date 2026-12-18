/**
 * cordisLlmPiAiBridge — IDE provider 账号 → 官方 llm-pi-ai 路由投影（主进程）。
 *
 * dsh 生态插件（如 dsh-pet 对话）经官方 ctx.llm 请求模型；官方把「用户自定义
 * provider」的接入做成 llm-pi-ai adapter：settings 的 `llm-pi-ai` section 供应
 * provider profiles（OpenAI/Anthropic 兼容直连），凭据经 credentials 服务按
 * credential-ref 解析（api-key + api + baseURL + models，缺省字段由 pi-ai
 * resolution 兜底）。本桥把 IDE 内核已配置的 provider 账号投影进去：
 *   - apiKey → credentials.set（官方凭据权威；仅值变化时写，减事件噪音）
 *   - 账号 → settings.replace('llm-pi-ai', { providers })
 *   - IDE 默认账号模型 → agentDefaultModel.saveSelection（插件对话的缺省模型跟随 IDE）
 * pi-ai adapter 随 settings 变化注册路由（官方 onChange 语义），IDE 侧零改动。
 *
 * 崩溃隔离：单账号凭据写入失败只落日志并剔除该路由，不阻断其余投影。
 */
import { aiLogger } from '../../../../../logger';
import { getProviderService } from '../../../../../openclaw/services/providers/provider-service';
import { getProviderApiKeyFromOpenClaw } from '../../../../../openclaw/utils/openclaw-auth';
import { getOpenClawProviderKeyForType } from '../../../../../openclaw/utils/provider-keys';
import { getApiKey } from '../../../../../openclaw/utils/secure-storage';
import type { ProviderAccount } from '../../../../../openclaw/shared/providers/types';
import { normalizeRoleModels } from '../../../chat/ideRoleModels';
import { isIdeModelMultimodalEnabled } from '../../../chat/modelMultimodalCore';
import type { IdeModelEntrySnapshot, IdeModelSettingsSnapshot } from '../../../chat/ideChatService';
import { getIdeYunaSettingsStore } from '../../../chat/ideYunaSettingsStore';
import { StoreStorageKey } from '../../../../../../consts';

/** IDE 账号投影输入面（ProviderAccount 的桥内窄化） */
export interface ProviderAccountProjection {
  /** 账号 id（同时作为 pi-ai 路由键） */
  id: string;
  /** 厂商类型（key fallback 链的 runtime key 推导用；缺省 custom） */
  vendorId?: string;
  /** 展示名 */
  label?: string;
  /** 端点（缺省跳过：无法直连） */
  baseUrl?: string;
  /** 线协议（官方 PROTOCOLS 词表：openai-completions / openai-responses / anthropic-messages） */
  apiProtocol?: string;
  /** 账号默认模型（agentDefaultModel 投影用） */
  model?: string;
  /** 额外请求头 */
  headers?: Record<string, string>;
  /** 自定义模型 id 列表（models 目录；空表示未知目录，跳过投影） */
  customModels?: readonly string[];
  /** 是否启用 */
  enabled?: boolean;
  /** 是否启用视觉（多模态）输入能力（账户级开关） */
  enableVision?: boolean;
  /** 逐个模型显式开启多模态的模型 id 列表（选择模型器按条目写入） */
  visionModels?: readonly string[] | undefined;
}

/** 投影输入（可注入，测试用） */
export interface IdeProviderProjectionInput {
  /** IDE 已配置账号 */
  accounts: readonly ProviderAccountProjection[];
  /** IDE 默认账号 id（缺省模型投影用） */
  defaultAccountId?: string | undefined;
  /** 外部插件专用模型（roleModels.plugin 命中的账号+模型；优先于 defaultAccountId 链） */
  pluginModelSelection?: { accountId: string; modelId: string } | undefined;
}

/**
 * 从 IDE 设置快照解析「外部插件专用模型」选择（roleModels.plugin → 条目 → 账号+模型）
 *
 * 模型条目 providerId 三形态映射：
 *   - `ocp-<账户id>`（平台桥接条目）→ 账户 id 取前缀后段
 *   - provider.migratedToAccountId（迁移条目）→ 账户 id 取迁移目标
 *   - 本地未迁移条目 → 无法投影（null，消费点回落默认账号链）
 *
 * @param snapshot IDE 设置快照（settings:get 同构）
 * @returns 账号 id + 模型 id；未配置/条目缺失/无法映射账号时 null
 */
export function resolvePluginModelSelection(
  snapshot: unknown,
): { accountId: string; modelId: string } | null {
  if (!snapshot || typeof snapshot !== 'object') {
    return null;
  }
  const settings = snapshot as IdeModelSettingsSnapshot;
  const pluginEntryId = normalizeRoleModels(settings.roleModels).plugin;
  if (!pluginEntryId) {
    return null;
  }
  const entry = (settings.models?.entries ?? []).find(
    (item: IdeModelEntrySnapshot) => item.id === pluginEntryId,
  );
  const modelId = entry?.requestName?.trim();
  if (!entry || !modelId) {
    return null;
  }
  const providerId = entry.providerId?.trim() ?? '';
  // info 平台桥接条目：providerId 形如 ocp-<账户id>
  if (providerId.startsWith('ocp-') && providerId.length > 4) {
    return { accountId: providerId.slice(4), modelId };
  }
  // info 迁移条目：原本地 provider 已迁移到平台账户
  if (providerId) {
    const provider = (settings.models?.providers ?? []).find((item) => item.id === providerId);
    const migratedAccountId = provider?.migratedToAccountId?.trim();
    if (migratedAccountId) {
      return { accountId: migratedAccountId, modelId };
    }
  }
  return null;
}

/** 官方 ctx 窄接口（credentials/settings/agentDefaultModel 服务面） */interface CordisLlmPiAiCtx {
  credentials?: {
    resolve?: (ref: string) => Promise<{ value: string } | undefined>;
    set: (ref: string, value: string) => Promise<void>;
  };
  settings?: {
    replace: (ns: string, section: object) => Promise<void>;
  };
  agentDefaultModel?: {
    currentSelection?: () => { provider?: string; model?: string } | undefined;
    saveSelection?: (next: { provider: string; model: string }) => Promise<void> | void;
  };
}

/** 官方 pi-ai 路由级默认值（dsh-llm-pi-ai resolution 兜底同值，仅显式化） */
const PI_AI_DEFAULT_CONTEXT_WINDOW = 262144;
const PI_AI_DEFAULT_MAX_TOKENS = 32768;

/** settings 命名空间（官方 llm-pi-ai adapter 自报） */
const PI_AI_NAMESPACE = 'llm-pi-ai';

import { getSharedPluginState } from '../../sharedPluginState';

/** 投影签名与投影来源标记（跨 chunk 共享单例） */
const projectionState = getSharedPluginState('cordisLlmPiAiBridge.state', () => ({
  /** 上次投影签名（providers/selection/accounts 序列化；同值跳过 settings.replace 防路由反复重注册） */
  lastProjectionSignature: null as string | null,
  /** 本次投影写入 llm-pi-ai 的 provider 路由集合（IDE 账号投影来源标记，供选择器过滤内部模型） */
  ideProjectedProviderIds: new Set<string>(),
}));

/**
 * 判定 provider 是否由 IDE 账号经 llm-pi-ai 桥接投影产生
 *
 * @param providerId provider 路由标识（ctx.llm provider id）
 * @returns 是否为 IDE 账号投影来源
 */
export function isIdeProjectedProviderId(providerId: string): boolean {
  return projectionState.ideProjectedProviderIds.has(providerId);
}

/**
 * 重置投影签名缓存（测试与 runtime dispose 时用；下次投影必然执行）
 */
export function resetProjectionSignature(): void {
  projectionState.lastProjectionSignature = null;
  projectionState.ideProjectedProviderIds.clear();
}

/** 官方线协议词表（pi-ai PROTOCOLS；词表外协议无法直连，跳过） */
const PI_AI_PROTOCOLS = new Set(['openai-completions', 'openai-responses', 'anthropic-messages']);

/**
 * 把账号 id 合法化为 credential-ref（POSIX 标识符：[A-Za-z_][A-Za-z0-9_]*）
 *
 * @param id 账号 id
 * @returns 合法化后的引用名（前缀固定，避免以数字开头）
 */
function credentialRefOf(id: string): string {
  return `IDE_PROVIDER_${id.replace(/[^A-Za-z0-9_]/g, '_')}`;
}

/**
 * 读取账号 API key（保持一致 provider-service 的 fallback 链：openclaw 运行时 key → accountId → vendor 前缀 key）
 *
 * @param account 账号投影
 * @returns key；未配置为 null
 */
async function readAccountApiKey(account: ProviderAccountProjection): Promise<string | null> {
  const runtimeProviderKey = getOpenClawProviderKeyForType(
    account.vendorId ?? 'custom',
    account.id,
  );
  return (
    (await getProviderApiKeyFromOpenClaw(runtimeProviderKey))
    ?? (await getApiKey(account.id))
    ?? (runtimeProviderKey !== account.id ? await getApiKey(runtimeProviderKey) : null)
  );
}

/**
 * 投影 IDE 账号进官方 llm-pi-ai 路由
 *
 * @param ctx cordis 根 Context（credentials/settings/agentDefaultModel 服务面按需提供）
 * @param input 投影输入（账号清单与默认账号）
 */
export async function projectIdeProvidersToCordis(
  ctx: unknown,
  input: IdeProviderProjectionInput,
): Promise<void> {
  const cordisCtx = (ctx ?? {}) as CordisLlmPiAiCtx;
  const credentials = cordisCtx.credentials;
  const settings = cordisCtx.settings;
  if (!credentials?.set || !settings?.replace) {
    aiLogger.warn('[cordis] IDE provider 投影跳过：credentials/settings 服务面不可用');
    return;
  }
  const providers: Record<string, unknown> = {};
  for (const account of input.accounts) {
    if (account.enabled === false) {
      continue;
    }
    // info pi-ai 直连需要端点与线协议；凭据缺失/端点缺失/协议词表外的账号跳过
    if (!account.baseUrl || !account.apiProtocol || !PI_AI_PROTOCOLS.has(account.apiProtocol)) {
      aiLogger.info(
        `[cordis] IDE provider 账号 "${account.id}" 投影跳过：baseUrl=${account.baseUrl ?? '(无)'} apiProtocol=${account.apiProtocol ?? '(无)'} enabled=${account.enabled}`,
      );
      continue;
    }
    const models = (account.customModels ?? []).filter((id) => id.trim().length > 0);
    // info 无模型目录的自定义路由在 pi-ai resolution 必然拒绝（resolves no models），跳过
    if (models.length === 0) {
      aiLogger.info(`[cordis] IDE provider 账号 "${account.id}" 投影跳过：无模型目录`);
      continue;
    }
    try {
      const apiKey = await readAccountApiKey(account);
      if (!apiKey) {
        aiLogger.info(`[cordis] IDE provider 账号 "${account.id}" 投影跳过：无 API key`);
        continue;
      }
      const ref = credentialRefOf(account.id);
      // info 仅值变化时写入：resolve 幂等读，凭据事件噪音最小化
      const stored = (await credentials.resolve?.(ref))?.value;
      if (stored !== apiKey) {
        await credentials.set(ref, apiKey);
      }
      // info 外部插件专用模型命中本账号时追加进目录：条目模型可能不在账号 customModels
      //      内（渲染层目录并入厂商静态目录），缺了会让 saveSelection 指向未注册模型
      const modelIds = models.slice();
      if (
        input.pluginModelSelection?.accountId === account.id &&
        !modelIds.includes(input.pluginModelSelection.modelId)
      ) {
        modelIds.push(input.pluginModelSelection.modelId);
      }
      const visionModels = new Set(account.visionModels ?? []);
      providers[account.id] = {
        apiKeyEnv: ref,
        displayName: account.label ?? account.id,
        api: account.apiProtocol,
        baseURL: account.baseUrl,
        headers: { ...(account.headers ?? {}) },
        defaultContextWindow: PI_AI_DEFAULT_CONTEXT_WINDOW,
        defaultMaxTokens: PI_AI_DEFAULT_MAX_TOKENS,
        models: modelIds.map((id) => ({
          id,
          name: id,
          ...(account.enableVision || visionModels.has(id)
            ? { input: ['text', 'image'] }
            : {}),
        })),
      };
    } catch (error) {
      aiLogger.warn(
        `[cordis] IDE provider 账号 "${account.id}" 投影失败（已跳过该路由）: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
  // info 记录本次投影路由集合（先于签名早退更新，保证来源标记与当前 providers 同口径）
  projectionState.ideProjectedProviderIds.clear();
  for (const providerId of Object.keys(providers)) {
    projectionState.ideProjectedProviderIds.add(providerId);
  }
  // info 投影签名去重：渲染层 models 域高频全量回写时避免 pi-ai 路由反复重注册
  const projectionSignature = JSON.stringify({
    providers,
    selection: input.pluginModelSelection ?? null,
    defaultAccountId: input.defaultAccountId ?? null,
    accounts: input.accounts.map((account) => [
      account.id,
      account.model ?? null,
      account.enableVision === true,
      account.visionModels ?? [],
    ]),
  });
  if (projectionSignature === projectionState.lastProjectionSignature) {
    return;
  }
  projectionState.lastProjectionSignature = projectionSignature;
  // info 全量替换 section：路由集合跟随 IDE 账号集（移除的账号不留旧 profile）
  await settings.replace(PI_AI_NAMESPACE, { providers });
  await projectDefaultModelSelection(cordisCtx, input, providers);
  // info 投影诊断：确认 pi-ai entry config 已带新路由（实机排查 adapter 注册链用）
  const editor = (ctx as { configEditor?: { entries?: () => Array<{ options?: { id?: unknown; config?: { providers?: Record<string, unknown> } } }> } }).configEditor;
  const piAiEntry = editor?.entries?.().find((entry) => entry.options?.id === PI_AI_NAMESPACE);
  const piAiRoutes = Object.keys(piAiEntry?.options?.config?.providers ?? {});
  aiLogger.info(
    `[cordis] IDE provider 投影完成：routes=${Object.keys(providers).join(',') || '(空)'} piAiEntryProviders=${piAiEntry ? (piAiRoutes.join(',') || '(空)') : 'entry-missing'} pluginModel=${input.pluginModelSelection ? `${input.pluginModelSelection.accountId}:${input.pluginModelSelection.modelId}` : '(未配置)'}`,
  );
}

/**
 * 把 IDE 缺省模型写进官方 agentDefaultModel（插件对话缺省模型跟随 IDE）
 *
 * 优先级：外部插件专用模型（roleModels.plugin，账号须命中本次投影集合）>
 * IDE 默认账号模型（defaultAccountId 或第一个可投影账号）。
 *
 * @param cordisCtx ctx 窄接口
 * @param input 投影输入
 * @param providers 本次投影的路由集合（键 = pi-ai 路由键 = 账号 id）
 */
async function projectDefaultModelSelection(
  cordisCtx: CordisLlmPiAiCtx,
  input: IdeProviderProjectionInput,
  providers: Record<string, unknown>,
): Promise<void> {
  const agentDefaultModel = cordisCtx.agentDefaultModel;
  // info 外部插件专用模型优先：命中本次投影集合（账号可投影）才生效，否则回落默认账号链；
  //      selection 形态保持一致官方 ModelSelection（provider/model），插件选择携带 accountId/modelId 键名需转译
  const pluginSelection =
    input.pluginModelSelection && input.pluginModelSelection.accountId in providers
      ? { provider: input.pluginModelSelection.accountId, model: input.pluginModelSelection.modelId }
      : undefined;
  const defaultAccount = input.accounts.find(
    (account) => account.id === input.defaultAccountId && account.enabled !== false,
  )
    // info IDE 未设默认账号时取第一个可投影账号：dsh 插件对话的缺省模型跟随 IDE 可用模型
    ?? input.accounts.find((account) => account.enabled !== false && typeof account.model === 'string' && account.model !== '');
  const fallbackSelection =
    defaultAccount?.model && defaultAccount.baseUrl
      ? { provider: defaultAccount.id, model: defaultAccount.model }
      : undefined;
  const next = pluginSelection ?? fallbackSelection;
  if (!agentDefaultModel?.saveSelection || !next) {
    return;
  }
  const current = agentDefaultModel.currentSelection?.();
  // info 同值跳过：避免每次投影都触发 selection 变更事件
  if (current?.provider === next.provider && current?.model === next.model) {
    return;
  }
  try {
    await agentDefaultModel.saveSelection(next);
  } catch (error) {
    aiLogger.warn(
      `[cordis] IDE 默认模型投影失败（不影响路由注册）: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/**
 * 从 IDE provider 体系读取账号并投影进 cordis（挂载点直调）
 *
 * @param ctx cordis 根 Context
 */
export async function syncIdeProvidersToCordis(ctx: unknown): Promise<void> {
  const service = getProviderService();
  const accounts = (await service.listAccounts()) as readonly (ProviderAccount & {
    metadata?: { customModels?: readonly string[]; enableVision?: boolean } | undefined;
  })[];
  const defaultAccountId = await service.getDefaultAccountId();
  // info 外部插件专用模型（roleModels.plugin）：设置快照解析条目→账号+模型，解析失败回落默认账号链
  const settingsSnapshot = getIdeYunaSettingsStore().get(
    StoreStorageKey.IdeYunaSettingsStore,
  ) as IdeModelSettingsSnapshot | undefined;
  const pluginModelSelection = resolvePluginModelSelection(settingsSnapshot);
  /**
   * 读取账户下显式开启多模态的模型请求名列表：
   * 平台桥接条目按 `ocp-<账户id>` 归属，迁移条目按 provider 的迁移目标账户归属。
   */
  const visionModelsByAccount = new Map<string, string[]>();
  const providers = settingsSnapshot?.models?.providers ?? [];
  for (const entry of settingsSnapshot?.models?.entries ?? []) {
    if (!entry?.id || !entry.requestName) {
      continue;
    }
    if (!isIdeModelMultimodalEnabled(entry.id, settingsSnapshot)) {
      continue;
    }
    const providerId = entry.providerId?.trim() ?? '';
    const migratedAccountId = providers
      .find((provider) => provider.id === providerId)
      ?.migratedToAccountId?.trim();
    const accountId = providerId.startsWith('ocp-') && providerId.length > 4
      ? providerId.slice(4)
      : migratedAccountId;
    if (!accountId) {
      continue;
    }
    const list = visionModelsByAccount.get(accountId) ?? [];
    if (!list.includes(entry.requestName)) {
      list.push(entry.requestName);
    }
    visionModelsByAccount.set(accountId, list);
  }
  await projectIdeProvidersToCordis(ctx, {
    accounts: accounts.map((account) => ({
      id: account.id,
      vendorId: account.vendorId,
      label: account.label,
      baseUrl: account.baseUrl,
      apiProtocol: account.apiProtocol,
      model: account.model,
      headers: account.headers,
      customModels: account.metadata?.customModels,
      enabled: account.enabled,
      enableVision: account.metadata?.enableVision === true,
      ...(visionModelsByAccount.has(account.id)
        ? { visionModels: visionModelsByAccount.get(account.id) }
        : {}),
    })),
    defaultAccountId,
    pluginModelSelection: pluginModelSelection ?? undefined,
  });
}
