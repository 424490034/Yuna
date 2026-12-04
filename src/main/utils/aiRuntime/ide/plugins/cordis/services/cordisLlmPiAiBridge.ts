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
}

/** 投影输入（可注入，测试用） */
export interface IdeProviderProjectionInput {
  /** IDE 已配置账号 */
  accounts: readonly ProviderAccountProjection[];
  /** IDE 默认账号 id（缺省模型投影用） */
  defaultAccountId?: string | undefined;
}

/** 官方 ctx 窄接口（credentials/settings/agentDefaultModel 服务面） */
interface CordisLlmPiAiCtx {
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
 * 读取账号 API key（对齐 provider-service 的 fallback 链：openclaw 运行时 key → accountId → vendor 前缀 key）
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
      providers[account.id] = {
        apiKeyEnv: ref,
        displayName: account.label ?? account.id,
        api: account.apiProtocol,
        baseURL: account.baseUrl,
        headers: { ...(account.headers ?? {}) },
        defaultContextWindow: PI_AI_DEFAULT_CONTEXT_WINDOW,
        defaultMaxTokens: PI_AI_DEFAULT_MAX_TOKENS,
        models: models.map((id) => ({ id, name: id })),
      };
    } catch (error) {
      aiLogger.warn(
        `[cordis] IDE provider 账号 "${account.id}" 投影失败（已跳过该路由）: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
  // info 全量替换 section：路由集合跟随 IDE 账号集（移除的账号不留旧 profile）
  await settings.replace(PI_AI_NAMESPACE, { providers });
  await projectDefaultModelSelection(cordisCtx, input);
  // info 投影诊断：确认 pi-ai entry config 已带新路由（实机排查 adapter 注册链用）
  const editor = (ctx as { configEditor?: { entries?: () => Array<{ options?: { id?: unknown; config?: { providers?: Record<string, unknown> } } }> } }).configEditor;
  const piAiEntry = editor?.entries?.().find((entry) => entry.options?.id === PI_AI_NAMESPACE);
  const piAiRoutes = Object.keys(piAiEntry?.options?.config?.providers ?? {});
  aiLogger.info(
    `[cordis] IDE provider 投影完成：routes=${Object.keys(providers).join(',') || '(空)'} piAiEntryProviders=${piAiEntry ? (piAiRoutes.join(',') || '(空)') : 'entry-missing'}`,
  );
}

/**
 * 把 IDE 默认账号模型写进官方 agentDefaultModel（插件对话缺省模型跟随 IDE）
 *
 * @param cordisCtx ctx 窄接口
 * @param input 投影输入
 */
async function projectDefaultModelSelection(
  cordisCtx: CordisLlmPiAiCtx,
  input: IdeProviderProjectionInput,
): Promise<void> {
  const agentDefaultModel = cordisCtx.agentDefaultModel;
  const defaultAccount = input.accounts.find(
    (account) => account.id === input.defaultAccountId && account.enabled !== false,
  )
    // info IDE 未设默认账号时取第一个可投影账号：dsh 插件对话的缺省模型跟随 IDE 可用模型
    ?? input.accounts.find((account) => account.enabled !== false && typeof account.model === 'string' && account.model !== '');
  if (!agentDefaultModel?.saveSelection || !defaultAccount?.model || !defaultAccount.baseUrl) {
    return;
  }
  const current = agentDefaultModel.currentSelection?.();
  const next = { provider: defaultAccount.id, model: defaultAccount.model };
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
    metadata?: { customModels?: readonly string[] } | undefined;
  })[];
  const defaultAccountId = await service.getDefaultAccountId();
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
    })),
    defaultAccountId,
  });
}
