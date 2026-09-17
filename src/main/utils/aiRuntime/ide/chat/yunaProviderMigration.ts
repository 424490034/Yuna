/**
 * Yuna IDE 存量本地模型配置 → OpenClaw 平台账户一次性迁移（幂等）
 *
 * 迁移规则：
 * - 跳过 OAuth 类本地 provider（codexAuth / oauthAuth，openclaw 无对应体系，保留本地）；
 * - 跳过未配置 apiKey 的 provider（占位条目无迁移价值）；
 * - 已迁移 provider（migratedToAccountId 已设置）跳过；
 * - 幂等兜底：按账户 metadata.migratedFromProviderId 查重，防止快照标记被
 *   渲染层全量回写覆盖后产生重复账户；
 * - paradigm 映射：openai-compatible → custom/openai-completions（baseUrl 补 /v1）、
 *   anthropic → anthropic/anthropic-messages、gemini → google/厂商默认协议；
 * - 迁移后回写 snapshot.models.providers[].migratedToAccountId（entries 不变，
 *   请求参数叠加层继续由条目本地配置承载）；
 * - 无默认账户时把首个迁移账户设为默认；完成后刷新平台账户缓存。
 */
import Store from 'electron-store';
import { randomUUID } from 'crypto';
import { StoreStorageKey } from '../../../../consts';
import { getProviderService } from '../../../openclaw/services/providers/provider-service';
import {
  syncDefaultProviderToRuntime,
  syncSavedProviderToRuntime,
} from '../../../openclaw/services/providers/provider-runtime-sync';
import { providerAccountToConfig } from '../../../openclaw/services/providers/provider-store';
import { getGatewayManager } from '../../../nodeServer/server/openclaw/instance';
import type { ProviderAccount } from '../../../openclaw/shared/providers/types';
import { refreshOpenClawAccountCache } from './openclawAccountCache';
import { stripLeakedMockModels } from '../../../nodeServer/server/ideAsync/settingsSnapshotSanitize';
import { aiLogger } from '../../../logger';

/** IDE 设置 electron-store（与 settingsRpc / ideChatService 同一存储文件） */
const migrationStore = new Store<Record<string, unknown>>({
  name: 'ide-yuna-settings',
});

/** 待迁移本地 provider 快照形状（与渲染层 UserLlmProvider 对齐的最小集合） */
interface MigratableProvider {
  id: string;
  displayName?: string;
  paradigm?: string;
  apiKey?: string;
  baseURL?: string;
  migratedToAccountId?: string;
  /** ChatGPT 登录凭证（存在时保留本地，不迁移） */
  codexAuth?: unknown;
  /** CLIProxy OAuth 凭证（存在时保留本地，不迁移） */
  oauthAuth?: unknown;
}

/** 进行中的迁移任务（去重，避免并发重复创建账户） */
let migrationTask: Promise<void> | null = null;

/** 生效 baseURL 规范化：openai-compatible 缺省补 /v1，其余仅去尾斜杠 */
function normalizeMigratedBaseUrl(
  baseURL: string | undefined,
  paradigm: string | undefined,
): string | undefined {
  const trimmed = (baseURL ?? '').trim().replace(/\/+$/, '');
  if (!trimmed) {
    return undefined;
  }
  if (paradigm !== 'openai-compatible') {
    return trimmed;
  }
  // info 与 legacy 路径一致：未携带版本路径时补 /v1，避免裸域名请求 404
  return /\/v\d+(\/|$)/.test(trimmed) ? trimmed : `${trimmed}/v1`;
}

/** 按 paradigm 推导迁移账户的 vendorId 与 apiProtocol */
function resolveMigratedVendor(
  paradigm: string | undefined,
): { vendorId: ProviderAccount['vendorId']; apiProtocol?: ProviderAccount['apiProtocol'] } {
  if (paradigm === 'anthropic') {
    return { vendorId: 'anthropic', apiProtocol: 'anthropic-messages' };
  }
  if (paradigm === 'gemini') {
    // info gemini 走 google 厂商定义默认协议（Gemini SDK），不显式声明 apiProtocol
    return { vendorId: 'google' };
  }
  return { vendorId: 'custom', apiProtocol: 'openai-completions' };
}

/** 构建迁移目标账户（id 带 m- 前缀与 UI 创建账户区分） */
function buildMigratedAccount(
  provider: MigratableProvider,
): { account: ProviderAccount; vendorId: ProviderAccount['vendorId'] } {
  const { vendorId, apiProtocol } = resolveMigratedVendor(provider.paradigm);
  const suffix = randomUUID().replace(/-/g, '').slice(0, 8);
  const now = new Date().toISOString();
  return {
    vendorId,
    account: {
      id: `${vendorId}-m-${suffix}`,
      vendorId,
      label: (provider.displayName ?? '').trim() || provider.id,
      authMode: 'api_key',
      baseUrl: normalizeMigratedBaseUrl(provider.baseURL, provider.paradigm),
      apiProtocol,
      model: undefined,
      enabled: true,
      isDefault: false,
      metadata: {
        migratedFromProviderId: provider.id,
      },
      createdAt: now,
      updatedAt: now,
    },
  };
}

/** 执行迁移（幂等）；并发调用共享同一任务 */
export async function runYunaProviderMigrationOnce(): Promise<void> {
  if (migrationTask) {
    return migrationTask;
  }
  migrationTask = (async () => {
    try {
      const snapshot = migrationStore.get(StoreStorageKey.IdeYunaSettingsStore) as
        | { models?: { providers?: MigratableProvider[] } }
        | undefined;
      const providers = snapshot?.models?.providers ?? [];
      if (providers.length === 0) {
        return;
      }

      const providerService = getProviderService();
      const manager = getGatewayManager();
      // info 本地副本：服务返回的数组可能是内部引用，禁止直接变更
      const knownAccounts = [...(await providerService.listAccounts())];
      const nextProviders = [...providers];
      let changed = false;

      for (let index = 0; index < providers.length; index += 1) {
        const provider = providers[index];
        // info OAuth 类与已迁移条目保留本地，不迁移
        if (provider.codexAuth || provider.oauthAuth || provider.migratedToAccountId) {
          continue;
        }
        const apiKey = (provider.apiKey ?? '').trim();
        if (!apiKey) {
          continue;
        }
        // info 幂等兜底：快照标记被渲染层回写覆盖时，按元数据查重只补标记
        const seeded = knownAccounts.find(
          (candidate) => candidate.metadata?.migratedFromProviderId === provider.id,
        );
        if (seeded) {
          nextProviders[index] = { ...provider, migratedToAccountId: seeded.id };
          changed = true;
          continue;
        }

        const { account, vendorId } = buildMigratedAccount(provider);
        const created = await providerService.createAccount(account, apiKey);
        await syncSavedProviderToRuntime(
          providerAccountToConfig(created),
          apiKey,
          manager,
        );
        knownAccounts.push(created);
        nextProviders[index] = { ...provider, migratedToAccountId: created.id };
        changed = true;
        aiLogger.info(
          `[yunaProviderMigration] 本地 provider「${provider.displayName || provider.id}」已迁移为平台账户 ${created.id}（${vendorId}）`,
        );
      }

      if (changed) {
        // info 无默认账户时把首个迁移账户设为默认，保持嵌入式助手可用
        const currentDefault = await providerService.getDefaultAccountId();
        if (!currentDefault) {
          const firstMigrated = nextProviders.find((p) => p.migratedToAccountId);
          if (firstMigrated?.migratedToAccountId) {
            await providerService.setDefaultAccount(firstMigrated.migratedToAccountId);
            await syncDefaultProviderToRuntime(firstMigrated.migratedToAccountId, manager);
          }
        }

        // info 写回前重读最新快照，按 provider.id 合并迁移标记：
        // info 迁移窗口内渲染层并发保存的 providers 变更（新增/删除/编辑）不被覆盖
        const fresh = migrationStore.get(StoreStorageKey.IdeYunaSettingsStore) as
          | { models?: { providers?: MigratableProvider[] } }
          | undefined;
        const freshProviders = fresh?.models?.providers ?? [];
        const markById = new Map(
          nextProviders
            .filter((item) => item.migratedToAccountId)
            .map((item) => [item.id, item.migratedToAccountId] as const),
        );
        const mergedProviders = freshProviders.map((item) => {
          const mark = markById.get(item.id);
          return mark ? { ...item, migratedToAccountId: mark } : item;
        });
        // info 写回前剥离 mock 泄漏条目（独立实例内存缓存可能为污染态，防瞬态再污染）
        const { next: sanitized } = stripLeakedMockModels({
          ...(fresh ?? {}),
          models: {
            ...(fresh?.models ?? {}),
            providers: mergedProviders,
          },
        });
        migrationStore.set(StoreStorageKey.IdeYunaSettingsStore, sanitized);
      }

      // info 迁移后刷新平台账户缓存，IDE 同步解析立即可用
      await refreshOpenClawAccountCache();
    } catch (err) {
      aiLogger.warn(
        `[yunaProviderMigration] 存量配置迁移失败（下次触发重试）: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      migrationTask = null;
    }
  })();
  return migrationTask;
}
