import {
  PROVIDER_DEFINITIONS,
  getProviderDefinition,
} from '../../shared/providers/registry';
import type {
  ProviderAccount,
  ProviderConfig,
  ProviderDefinition,
  ProviderType,
} from '../../shared/providers/types';
import { BUILTIN_PROVIDER_TYPES } from '../../shared/providers/types';
import { ensureProviderStoreMigrated } from './provider-migration';
import {
  deleteProviderAccount,
  getDefaultProviderAccountId,
  getProviderAccount,
  listProviderAccounts,
  providerAccountToConfig,
  providerConfigToAccount,
  saveProviderAccount,
  setDefaultProviderAccount,
} from './provider-store';
import {
  deleteApiKey,
  deleteProvider,
  getApiKey,
  hasApiKey,
  setDefaultProvider,
  storeApiKey,
} from '../../utils/secure-storage';
import {
  getActiveOpenClawProviders,
  getOpenClawProvidersConfig,
  getProviderApiKeyFromOpenClaw,
} from '../../utils/openclaw-auth';
import { CLAWX_OPENAI_IMAGE_PROVIDER_KEY } from '../../utils/openclaw-image-relay-constants';
import {
  getAliasSourceTypes,
  getOpenClawProviderKeyForType,
} from '../../utils/provider-keys';
import type { ProviderWithKeyInfo } from '../../shared/providers/types';
import { logger } from '../../utils/logger';

function maskApiKey(apiKey: string | null): string | null {
  if (!apiKey) return null;
  if (apiKey.length > 12) {
    return `${apiKey.substring(0, 4)}${'*'.repeat(apiKey.length - 8)}${apiKey.substring(apiKey.length - 4)}`;
  }
  return '*'.repeat(apiKey.length);
}

const legacyProviderApiWarned = new Set<string>();

function logLegacyProviderApiUsage(method: string, replacement: string): void {
  if (legacyProviderApiWarned.has(method)) {
    return;
  }
  legacyProviderApiWarned.add(method);
  logger.warn(
    `[provider-migration] Legacy provider API "${method}" is deprecated. Migrate to "${replacement}".`,
  );
}

// info 比较两个 metadata 对象是否深度相等（用于判断是否需要同步）
function providerMetadataEquals(
  left: ProviderAccount['metadata'] | undefined,
  right: ProviderAccount['metadata'] | undefined,
): boolean {
  return JSON.stringify(left ?? null) === JSON.stringify(right ?? null);
}

// info 合并已有 metadata 与从 openclaw.json 同步的 metadata
// info customModels 以同步源为准，为空时移除该键
function mergeSyncedProviderMetadata(
  existing: ProviderAccount['metadata'] | undefined,
  synced: ProviderAccount['metadata'] | undefined,
): ProviderAccount['metadata'] | undefined {
  const next = { ...(existing ?? {}) };
  if (synced?.customModels && synced.customModels.length > 0) {
    next.customModels = synced.customModels;
  } else {
    delete next.customModels;
  }
  return Object.keys(next).length > 0 ? next : undefined;
}

export class ProviderService {
  async listVendors(): Promise<ProviderDefinition[]> {
    return PROVIDER_DEFINITIONS;
  }

  async listAccounts(): Promise<ProviderAccount[]> {
    await ensureProviderStoreMigrated();

    // ── openclaw.json is the ONLY source of truth ──
    // The provider list is derived entirely from openclaw.json.
    // The electron-store is only used as a metadata cache (label, authMode, etc.).

    const { providers: openClawProviders, defaultModel } =
      await getOpenClawProvidersConfig();
    const activeProviders = await getActiveOpenClawProviders();

    if (activeProviders.size === 0) {
      return [];
    }

    // info 过滤内部专用 provider（如图片生成转发），不参与对话供应商列表
    activeProviders.delete(CLAWX_OPENAI_IMAGE_PROVIDER_KEY);

    // Read store accounts as a lookup cache (NOT as the source of what to display).
    const allStoreAccounts = await listProviderAccounts();

    // Index store accounts by their openclaw runtime key for fast lookup.
    const storeByKey = new Map<string, ProviderAccount[]>();
    for (const account of allStoreAccounts) {
      const ock = getOpenClawProviderKeyForType(account.vendorId, account.id);
      const group = storeByKey.get(ock) ?? [];
      group.push(account);
      storeByKey.set(ock, group);
    }

    const result: ProviderAccount[] = [];
    const processedKeys = new Set<string>();

    // For each active provider in openclaw.json, produce exactly ONE account.
    for (const key of activeProviders) {
      if (processedKeys.has(key)) continue;
      processedKeys.add(key);

      let storeGroup = storeByKey.get(key) ?? [];

      // info 当 storeGroup 为空时，检查 alias target key
      // info 处理 openclaw.json key 与 getOpenClawProviderKeyForType 返回值不一致的情况
      // info 例如 openclaw.json 中 key 为 "zai"，但 store 账户被索引在 "zhipu" 下
      if (storeGroup.length === 0) {
        const aliasTarget = getOpenClawProviderKeyForType(key, key);
        if (aliasTarget && aliasTarget !== key) {
          const aliasGroup = storeByKey.get(aliasTarget) ?? [];
          if (aliasGroup.length > 0) {
            storeGroup = aliasGroup;
            // info 标记 alias target 已处理，避免后续重复处理
            processedKeys.add(aliasTarget);
          }
        }
      }

      if (storeGroup.length > 0) {
        // Pick the best store account for this key:
        // 1. Prefer alias variants (e.g. minimax-portal-cn over minimax-portal)
        // 2. Among equal variants, prefer the most recently updated
        const aliasAccounts = storeGroup.filter((a) => a.vendorId !== key);
        const candidates =
          aliasAccounts.length > 0 ? aliasAccounts : storeGroup;
        candidates.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

        // Clean up orphaned duplicates from the store.
        let kept = candidates[0];
        for (const account of storeGroup) {
          if (account.id !== kept.id) {
            logger.info(
              `[provider-sync] Removing orphaned account "${account.id}" for key "${key}" (keeping "${kept.id}")`,
            );
            await deleteProviderAccount(account.id);
          }
        }

        // info 从 openclaw.json 同步 customModels 和默认模型到 store 账户
        const entry = openClawProviders[key];
        if (entry) {
          const [syncedAccount] =
            ProviderService.buildAccountsFromOpenClawEntries(
              { [key]: entry },
              new Set(),
              new Set(),
              defaultModel,
            );
          if (syncedAccount) {
            const nextMetadata = mergeSyncedProviderMetadata(
              kept.metadata,
              syncedAccount.metadata,
            );
            const shouldSyncSelectedModel =
              defaultModel?.startsWith(`${key}/`) ?? false;
            const nextModel = shouldSyncSelectedModel
              ? syncedAccount.model
              : kept.model;
            // info 协议同步：openclaw.json 声明了 api 且与 store 不一致时以声明为准
            // info （修复历史 seed 丢协议的存量数据；未声明时保留 store 现值不动）
            const nextApiProtocol =
              syncedAccount.apiProtocol ?? kept.apiProtocol;
            const shouldSyncModelState =
              kept.model !== nextModel ||
              kept.apiProtocol !== nextApiProtocol ||
              !providerMetadataEquals(kept.metadata, nextMetadata);
            if (shouldSyncModelState) {
              kept = {
                ...kept,
                model: nextModel,
                apiProtocol: nextApiProtocol,
                metadata: nextMetadata,
                updatedAt: new Date().toISOString(),
              };
              await saveProviderAccount(kept);
            }
          }
        }

        result.push(kept);
      } else {
        // No store account for this key — create a seed from openclaw.json.
        const entry = openClawProviders[key];
        if (entry) {
          const seeded = ProviderService.buildAccountsFromOpenClawEntries(
            { [key]: entry },
            new Set(),
            new Set(),
            defaultModel,
          );
          for (const account of seeded) {
            // info 检查是否已存在同 ID 的账户（可能因 alias key 不匹配而未在 storeByKey 中找到）
            // info 若存在，保留用户已设置的 model，仅同步 customModels 元数据
            const existingAccount = await getProviderAccount(account.id);
            if (existingAccount) {
              const nextMetadata = mergeSyncedProviderMetadata(
                existingAccount.metadata,
                account.metadata,
              );
              const shouldSyncSelectedModel =
                defaultModel?.startsWith(`${key}/`) ?? false;
              const nextModel = shouldSyncSelectedModel
                ? account.model
                : existingAccount.model;
              // info 协议同步：openclaw.json 声明了 api 且与 store 不一致时以声明为准
              const nextApiProtocol =
                account.apiProtocol ?? existingAccount.apiProtocol;
              const shouldSyncModelState =
                existingAccount.model !== nextModel ||
                existingAccount.apiProtocol !== nextApiProtocol ||
                !providerMetadataEquals(existingAccount.metadata, nextMetadata);
              if (shouldSyncModelState) {
                const updated: ProviderAccount = {
                  ...existingAccount,
                  model: nextModel,
                  apiProtocol: nextApiProtocol,
                  metadata: nextMetadata,
                  updatedAt: new Date().toISOString(),
                };
                await saveProviderAccount(updated);
                result.push(updated);
              } else {
                result.push(existingAccount);
              }
              logger.info(
                `[provider-sync] Synced existing account "${account.id}" for key "${key}" (alias mismatch)`,
              );
            } else {
              await saveProviderAccount(account);
              result.push(account);
              logger.info(
                `[provider-sync] Seeded provider account "${account.id}" from openclaw.json`,
              );
            }
          }
        }
      }
    }

    return result;
  }

  /**
   * Build ProviderAccount objects from OpenClaw config entries, skipping any
   * whose id or vendorId is already represented by an existing account.
   */
  static buildAccountsFromOpenClawEntries(
    providers: Record<string, Record<string, unknown>>,
    existingIds: Set<string>,
    existingVendorIds: Set<string>,
    defaultModel: string | undefined,
  ): ProviderAccount[] {
    const defaultModelProvider = defaultModel?.includes('/')
      ? defaultModel.split('/')[0]
      : undefined;

    const now = new Date().toISOString();
    const built: ProviderAccount[] = [];

    for (const [key, entry] of Object.entries(providers)) {
      if (existingIds.has(key)) continue;

      const definition = getProviderDefinition(key);
      const isBuiltin = (BUILTIN_PROVIDER_TYPES as readonly string[]).includes(
        key,
      );
      let vendorId = isBuiltin ? key : 'custom';

      // info OpenClaw 仅保存单个 `zai` key；根据 baseUrl 区分 CN / Global UI vendor
      if (key === 'zai') {
        const baseUrl =
          typeof entry.baseUrl === 'string' ? entry.baseUrl.toLowerCase() : '';
        vendorId = baseUrl.includes('api.z.ai') ? 'zai-global' : 'zai';
      }

      // Skip if an account with this vendorId already exists (e.g. user already
      // created "openrouter-uuid" via UI — no need to import bare "openrouter").
      if (existingVendorIds.has(vendorId)) continue;

      // Skip if an alias source type already exists.
      // e.g. openclaw.json has "minimax-portal" but account vendorId is "minimax-portal-cn"
      const aliasSources = getAliasSourceTypes(key);
      if (aliasSources.some((source) => existingVendorIds.has(source))) {
        continue;
      }

      const baseUrl =
        typeof entry.baseUrl === 'string'
          ? entry.baseUrl
          : definition?.providerConfig?.baseUrl;

      // info 从 openclaw.json 的 api 字段恢复协议声明（custom/ollama 等无内置定义的供应商
      // info 唯一协议来源就是 entry.api；丢弃会导致 resolve 阶段兜底成 openai-completions，
      // info 使声明 anthropic-messages 的裸域名账户被错误路由到 chat/completions 端点）
      const KNOWN_PROTOCOLS: readonly string[] = [
        'openai-completions',
        'openai-responses',
        'anthropic-messages',
        'google-gemini',
      ];
      const entryApi =
        typeof entry.api === 'string' && KNOWN_PROTOCOLS.includes(entry.api)
          ? (entry.api as ProviderAccount['apiProtocol'])
          : undefined;

      // info 从 openclaw.json 的 models 数组解析自定义模型列表
      // info 剥离 provider 前缀（如 "zai/GLM-5V-Turbo" → "GLM-5V-Turbo"），避免累积前缀
      const modelPrefix = `${key}/`;
      const customModels = Array.isArray(entry.models)
        ? Array.from(
            new Set(
              entry.models
                .map((item) => {
                  if (!item || typeof item !== 'object' || Array.isArray(item))
                    return '';
                  const raw = (item as Record<string, unknown>).id;
                  if (typeof raw !== 'string') return '';
                  const trimmed = raw.trim();
                  return trimmed.startsWith(modelPrefix)
                    ? trimmed.slice(modelPrefix.length)
                    : trimmed;
                })
                .filter(Boolean),
            ),
          )
        : undefined;

      // info 从 defaultModel 推断账户默认模型，剥离 provider 前缀
      // info 避免下次 sync 时 ${ock}/${config.model} 再次添加前缀导致累积
      let model: string | undefined;
      if (defaultModelProvider === key && defaultModel) {
        model = defaultModel.startsWith(modelPrefix)
          ? defaultModel.slice(modelPrefix.length)
          : defaultModel;
      } else if (definition?.defaultModelId) {
        model = definition.defaultModelId;
      }

      const account: ProviderAccount = {
        id: key,
        vendorId: vendorId as ProviderAccount['vendorId'] as ProviderType,
        label: definition?.name ?? key.charAt(0).toUpperCase() + key.slice(1),
        authMode: definition?.defaultAuthMode ?? 'api_key',
        baseUrl,
        // info 协议优先取 openclaw.json 显式声明，缺省时回退厂商定义模板
        apiProtocol: entryApi ?? definition?.providerConfig?.api,
        headers:
          entry.headers && typeof entry.headers === 'object'
            ? (entry.headers as Record<string, string>)
            : undefined,
        model,
        metadata:
          customModels && customModels.length > 0
            ? {
                ...(entry.metadata && typeof entry.metadata === 'object'
                  ? (entry.metadata as ProviderAccount['metadata'])
                  : {}),
                customModels,
              }
            : entry.metadata && typeof entry.metadata === 'object'
              ? (entry.metadata as ProviderAccount['metadata'])
              : undefined,
        enabled: true,
        isDefault: false,
        createdAt: now,
        updatedAt: now,
      };

      built.push(account);
    }

    return built;
  }

  async getAccount(accountId: string): Promise<ProviderAccount | null> {
    await ensureProviderStoreMigrated();
    return getProviderAccount(accountId);
  }

  async getDefaultAccountId(): Promise<string | undefined> {
    await ensureProviderStoreMigrated();
    return getDefaultProviderAccountId();
  }

  async createAccount(
    account: ProviderAccount,
    apiKey?: string,
  ): Promise<ProviderAccount> {
    await ensureProviderStoreMigrated();
    // Only save to providerAccounts store — do NOT call saveProvider() which
    // writes to the legacy `providers` store and causes phantom/duplicate issues.
    await saveProviderAccount(account);
    if (apiKey !== undefined && apiKey.trim()) {
      await storeApiKey(account.id, apiKey.trim());
    }
    return (await getProviderAccount(account.id)) ?? account;
  }

  async updateAccount(
    accountId: string,
    patch: Partial<ProviderAccount>,
    apiKey?: string,
  ): Promise<ProviderAccount> {
    await ensureProviderStoreMigrated();
    const existing = await getProviderAccount(accountId);
    if (!existing) {
      throw new Error('Provider account not found');
    }

    const nextAccount: ProviderAccount = {
      ...existing,
      ...patch,
      id: accountId,
      updatedAt: patch.updatedAt ?? new Date().toISOString(),
    };

    // Only save to providerAccounts store — skip legacy saveProvider().
    await saveProviderAccount(nextAccount);
    if (apiKey !== undefined) {
      const trimmedKey = apiKey.trim();
      if (trimmedKey) {
        await storeApiKey(accountId, trimmedKey);
      } else {
        await deleteApiKey(accountId);
      }
      // info 凭据轮换：换 key 后重置账号级状态（清 runtimeConfig 缓存 + 鉴权轮换态），
      // info 避免换 key 后仍沿用旧失效配置/模型目录（GAP-6）。
      // info 动态 import 断循环依赖（AiRuntimeCore → resolveRuntimeConfig → 本模块）；fire-and-forget 不阻塞保存
      void import('../../../aiRuntime/core/credentialRotationReset')
        .then(({ resetAccountStateOnCredentialChange }) => {
          resetAccountStateOnCredentialChange('provider-service.updateAccount');
        })
        .catch(() => {
          // info 重置失败不阻断凭据保存主流程（下次 resolve 仍会自然重读）
        });
    }

    return (await getProviderAccount(accountId)) ?? nextAccount;
  }

  async deleteAccount(accountId: string): Promise<boolean> {
    await ensureProviderStoreMigrated();
    return deleteProvider(accountId);
  }

  /**
   * 基于 listAccounts() 返回的账户列表生成 ProviderWithKeyInfo 输出
   * 输出契约与废弃的 listLegacyProvidersWithKeyInfo 完全一致（含 hasKey / keyMasked）
   * @param accounts 可选：调用方已获取的账户列表，传入时复用避免重复调用 listAccounts()
   */
  async listAccountsWithKeyInfo(
    accounts?: ProviderAccount[],
  ): Promise<ProviderWithKeyInfo[]> {
    const providerList = accounts ?? (await this.listAccounts());
    const results: ProviderWithKeyInfo[] = [];
    for (const account of providerList) {
      const provider = providerAccountToConfig(account);
      const runtimeProviderKey = getOpenClawProviderKeyForType(
        provider.type,
        provider.id,
      );
      const apiKey =
        (await getProviderApiKeyFromOpenClaw(runtimeProviderKey)) ??
        (await getApiKey(provider.id)) ??
        (runtimeProviderKey !== provider.id
          ? await getApiKey(runtimeProviderKey)
          : null);
      results.push({
        ...provider,
        hasKey: !!apiKey,
        keyMasked: maskApiKey(apiKey),
      });
    }
    return results;
  }

  /**
   * @deprecated Use getAccount(accountId).
   */
  async getLegacyProvider(providerId: string): Promise<ProviderConfig | null> {
    logLegacyProviderApiUsage('getLegacyProvider', 'getAccount');
    await ensureProviderStoreMigrated();
    const account = await getProviderAccount(providerId);
    return account ? providerAccountToConfig(account) : null;
  }

  /**
   * @deprecated Use createAccount()/updateAccount().
   */
  async saveLegacyProvider(config: ProviderConfig): Promise<void> {
    logLegacyProviderApiUsage(
      'saveLegacyProvider',
      'createAccount/updateAccount',
    );
    await ensureProviderStoreMigrated();
    const account = providerConfigToAccount(config);
    const existing = await getProviderAccount(config.id);
    if (existing) {
      await this.updateAccount(config.id, account);
      return;
    }
    await this.createAccount(account);
  }

  /**
   * @deprecated Use deleteAccount(accountId).
   */
  async deleteLegacyProvider(providerId: string): Promise<boolean> {
    logLegacyProviderApiUsage('deleteLegacyProvider', 'deleteAccount');
    await ensureProviderStoreMigrated();
    await this.deleteAccount(providerId);
    return true;
  }

  /**
   * @deprecated Use setDefaultAccount(accountId).
   */
  async setDefaultLegacyProvider(providerId: string): Promise<void> {
    logLegacyProviderApiUsage('setDefaultLegacyProvider', 'setDefaultAccount');
    await this.setDefaultAccount(providerId);
  }

  /**
   * @deprecated Use getDefaultAccountId().
   */
  async getDefaultLegacyProvider(): Promise<string | undefined> {
    logLegacyProviderApiUsage(
      'getDefaultLegacyProvider',
      'getDefaultAccountId',
    );
    return this.getDefaultAccountId();
  }

  /**
   * @deprecated Use secret-store APIs by accountId.
   */
  async setLegacyProviderApiKey(
    providerId: string,
    apiKey: string,
  ): Promise<boolean> {
    logLegacyProviderApiUsage(
      'setLegacyProviderApiKey',
      'setProviderSecret(accountId, api_key)',
    );
    return storeApiKey(providerId, apiKey);
  }

  /**
   * @deprecated Use secret-store APIs by accountId.
   */
  async getLegacyProviderApiKey(providerId: string): Promise<string | null> {
    logLegacyProviderApiUsage(
      'getLegacyProviderApiKey',
      'getProviderSecret(accountId)',
    );
    const provider = await this.getLegacyProvider(providerId);
    const runtimeProviderKey = provider
      ? getOpenClawProviderKeyForType(provider.type, provider.id)
      : providerId;
    return (
      (await getProviderApiKeyFromOpenClaw(runtimeProviderKey)) ??
      (await getApiKey(providerId)) ??
      (runtimeProviderKey !== providerId
        ? await getApiKey(runtimeProviderKey)
        : null)
    );
  }

  /**
   * @deprecated Use secret-store APIs by accountId.
   */
  async deleteLegacyProviderApiKey(providerId: string): Promise<boolean> {
    logLegacyProviderApiUsage(
      'deleteLegacyProviderApiKey',
      'deleteProviderSecret(accountId)',
    );
    return deleteApiKey(providerId);
  }

  /**
   * @deprecated Use secret-store APIs by accountId.
   */
  async hasLegacyProviderApiKey(providerId: string): Promise<boolean> {
    logLegacyProviderApiUsage(
      'hasLegacyProviderApiKey',
      'getProviderSecret(accountId)',
    );
    const provider = await this.getLegacyProvider(providerId);
    const runtimeProviderKey = provider
      ? getOpenClawProviderKeyForType(provider.type, provider.id)
      : providerId;
    if (await getProviderApiKeyFromOpenClaw(runtimeProviderKey)) {
      return true;
    }
    if (
      runtimeProviderKey !== providerId &&
      (await hasApiKey(runtimeProviderKey))
    ) {
      return true;
    }
    return hasApiKey(providerId);
  }

  async setDefaultAccount(accountId: string): Promise<void> {
    await ensureProviderStoreMigrated();
    await setDefaultProviderAccount(accountId);
    await setDefaultProvider(accountId);
  }

  getVendorDefinition(vendorId: string): ProviderDefinition | undefined {
    return getProviderDefinition(vendorId);
  }
}

const providerService = new ProviderService();

export function getProviderService(): ProviderService {
  return providerService;
}
