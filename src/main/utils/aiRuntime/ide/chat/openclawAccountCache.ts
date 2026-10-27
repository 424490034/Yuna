/**
 * OpenClaw 平台账户运行时缓存（供同步解析路径读取）
 *
 * IDE 模型解析（resolveIdeModelRuntimeConfig）是同步函数，无法等待
 * provider-service / 密钥存储的异步读取；此处维护一份「账户 + 有效 apiKey +
 * 厂商默认端点/协议」的内存快照：
 * - provider 变更路由（upsert/del/default/accounts）成功后主动刷新；
 * - 同步读取时若缓存为空或超期，后台触发刷新（本次仍用旧值，不阻塞请求）。
 */
import { getProviderService } from '../../../openclaw/services/providers/provider-service';
import { getOpenClawProviderKeyForType } from '../../../openclaw/utils/provider-keys';
import { getProviderDefinition } from '../../../openclaw/shared/providers/registry';
import { resolveAccountApiKey } from '../../core/resolveAIAssistantRuntimeConfig';
import { aiLogger } from '../../../logger';

/** 缓存中的平台账户条目（已并入厂商默认端点/协议，方便纯函数消费） */
export interface CachedOpenClawAccount {
  /** 账户 id（内置=openclaw key 如 zai；UI 创建=uuid 形态） */
  id: string;
  /** 厂商标识（zai/anthropic/google/custom 等） */
  vendorId: string;
  /** 显示名称 */
  label: string;
  /** 生效接口地址（账户 baseUrl 优先，缺省回退厂商定义默认值） */
  baseUrl: string;
  /** 生效 API 协议（账户声明优先，缺省回退厂商定义默认值，最终兜底 openai-completions） */
  apiProtocol: string;
  /** 有效 API Key（electron-store / auth-profiles 已解析） */
  apiKey: string;
  /** 运行时 key（Gateway modelRef 前缀，如 minimax-portal-cn → minimax-portal） */
  runtimeKey: string;
  /** 自定义请求头（账户 headers 原样透传，主路径 resolveAIAssistantRuntimeConfig 同语义） */
  headers?: Record<string, string>;
  /** Anthropic 接口版本覆盖（opt-in；账户配置时透传，缺省 2023-06-01） */
  anthropicApiVersion?: string;
}

/** 缓存 TTL：超期后由下次同步读取触发后台刷新 */
const CACHE_TTL_MS = 15_000;

/** 进程级内存缓存 */
let cacheEntries: CachedOpenClawAccount[] = [];

/** 进行中的刷新任务（去重，避免并发重建） */
let refreshTask: Promise<void> | null = null;

/** 上次成功刷新时间戳 */
let lastRefreshAt = 0;

/** 拉取全部账户并解析有效 Key，重建内存缓存（失败时保留旧缓存） */
export async function refreshOpenClawAccountCache(): Promise<void> {
  if (refreshTask) {
    return refreshTask;
  }
  refreshTask = (async () => {
    try {
      const accounts = await getProviderService().listAccounts();
      const entries: CachedOpenClawAccount[] = [];
      for (const account of accounts) {
        if (!account.enabled) {
          continue;
        }
        const definition = getProviderDefinition(account.vendorId);
        const apiKey = await resolveAccountApiKey(account.id, account.vendorId);
        entries.push({
          id: account.id,
          vendorId: account.vendorId,
          label: account.label,
          baseUrl: (account.baseUrl || definition?.providerConfig?.baseUrl || '').trim(),
          apiProtocol: (
            account.apiProtocol
            || definition?.providerConfig?.api
            || 'openai-completions'
          ).trim(),
          apiKey,
          runtimeKey: getOpenClawProviderKeyForType(account.vendorId, account.id),
          ...(account.headers ? { headers: account.headers } : {}),
          ...(account.anthropicApiVersion ? { anthropicApiVersion: account.anthropicApiVersion } : {}),
        });
      }
      cacheEntries = entries;
      lastRefreshAt = Date.now();
    } catch (err) {
      aiLogger.warn(
        `[openclawAccountCache] 刷新平台账户缓存失败: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      refreshTask = null;
    }
  })();
  return refreshTask;
}

/** 保证缓存可用：为空或超期时后台触发刷新（fire-and-forget，不阻塞调用方） */
export function ensureOpenClawAccountCacheFresh(): void {
  if (refreshTask) {
    return;
  }
  if (cacheEntries.length === 0 || Date.now() - lastRefreshAt > CACHE_TTL_MS) {
    void refreshOpenClawAccountCache();
  }
}

/** 同步读取缓存快照 */
export function getCachedOpenClawAccounts(): CachedOpenClawAccount[] {
  return cacheEntries;
}
