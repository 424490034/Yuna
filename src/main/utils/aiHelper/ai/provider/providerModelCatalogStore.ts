// info Provider 模型目录权威缓存存储：ide-yuna-settings electron-store 的 providerModelCatalog 域
// info 沿用既有设置存储链路（getIdeYunaSettingsStore 进程级单例），不新建存储层

import { StoreStorageKey } from '../../../../consts';
import { getIdeYunaSettingsStore } from '../../../aiRuntime/ide/chat/ideYunaSettingsStore';
import type { ModelListItem } from './listModels';
import {
  DEFAULT_MODEL_MATERIALIZATION_POLICY,
  mergeProviderModelCatalog,
  normalizeCatalog,
  normalizeModelMaterializationPolicy,
  type ProviderModelCatalog,
} from './providerModelCatalogCore';
import {
  clearDiscoveredModelRegistry,
  registerDiscoveredModelMetadata,
} from './discoveredModelRegistry';
import {
  clearDiscoveredPricingRegistry,
  registerDiscoveredPricing,
} from '../../../aiRuntime/ide/stats/discoveredPricingRegistry';

/** 目录域键（settings store 顶层键，域值为 providerId → 目录映射） */
const CATALOG_DOMAIN_KEY = 'providerModelCatalog';

/** 元数据索引是否已从持久化目录重建 */
let hydrated = false;

/** 读取目录域映射（providerId → 未知值；缺失/非法返回空对象） */
function readCatalogDomain(): Record<string, unknown> {
  try {
    const root = getIdeYunaSettingsStore().get(
      StoreStorageKey.IdeYunaSettingsStore,
    ) as Record<string, unknown> | undefined;
    const domain = root?.[CATALOG_DOMAIN_KEY];
    if (!domain || typeof domain !== 'object' || Array.isArray(domain)) {
      return {};
    }
    return domain as Record<string, unknown>;
  } catch {
    return {};
  }
}

/** 判断值是否为旧版 provider 直存目录形状 */
function isLegacyCatalogShape(value: unknown): boolean {
  return (
    !!value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    'models' in value &&
    'updatedAt' in value
  );
}

/** 读取 provider 节点并按策略映射（旧版直存目录迁移为缺省策略） */
function readPolicyMap(providerValue: unknown): Record<string, unknown> {
  if (!providerValue || typeof providerValue !== 'object' || Array.isArray(providerValue)) {
    return {};
  }
  if (isLegacyCatalogShape(providerValue)) {
    return { [DEFAULT_MODEL_MATERIALIZATION_POLICY]: providerValue };
  }
  return { ...(providerValue as Record<string, unknown>) };
}

/**
 * 读取指定 provider + 物化策略的权威目录
 *
 * @param providerId provider 标识
 * @param materializationPolicy 物化策略（缺省 default）
 * @returns 目录（无缓存或形状非法返回 undefined）
 */
export function readProviderModelCatalog(
  providerId: string,
  materializationPolicy: string = DEFAULT_MODEL_MATERIALIZATION_POLICY,
): ProviderModelCatalog | undefined {
  const policy = normalizeModelMaterializationPolicy(materializationPolicy);
  const providerValue = readCatalogDomain()[providerId];
  const policyMap = readPolicyMap(providerValue);
  let raw = policyMap[policy];
  // info 兼容旧调用方：缺省读取且仅有一个策略行时返回该行；多策略必须显式指定
  if (raw === undefined && policy === DEFAULT_MODEL_MATERIALIZATION_POLICY) {
    const values = Object.values(policyMap);
    if (values.length === 1) {
      raw = values[0];
    }
  }
  const catalog = normalizeCatalog(raw);
  if (!catalog) {
    return undefined;
  }
  return {
    ...catalog,
    materializationPolicy: catalog.materializationPolicy ?? policy,
  };
}

/** 将目录写入 provider 的策略映射（保留同 provider 其他策略行） */
function writeProviderModelCatalog(providerId: string, catalog: ProviderModelCatalog): void {
  const policy = normalizeModelMaterializationPolicy(catalog.materializationPolicy);
  const root = getIdeYunaSettingsStore().get(
    StoreStorageKey.IdeYunaSettingsStore,
  ) as Record<string, unknown> | undefined;
  const next = { ...(root ?? {}) };
  const domain = readCatalogDomain();
  const policyMap = readPolicyMap(domain[providerId]);
  policyMap[policy] = { ...catalog, materializationPolicy: policy };
  next[CATALOG_DOMAIN_KEY] = { ...domain, [providerId]: policyMap };
  getIdeYunaSettingsStore().set(StoreStorageKey.IdeYunaSettingsStore, next);
}

/**
 * 拉取成功后的权威刷新点（按物化策略隔离）
 *
 * @param input provider / 物化策略 / 本次模型列表 / 时间戳
 * @returns 合并后的目录
 */
export function recordProviderModelDiscoveryForPolicy(input: {
  /** provider 标识 */
  providerId: string;
  /** 物化策略 */
  materializationPolicy?: string;
  /** 本次拉取到的模型列表 */
  fresh: ModelListItem[];
  /** 当前时间戳（缺省取系统时间） */
  now?: number;
}): ProviderModelCatalog {
  const policy = normalizeModelMaterializationPolicy(input.materializationPolicy);
  const nowTs = input.now ?? Date.now();
  const merged = mergeProviderModelCatalog({
    previous: readProviderModelCatalog(input.providerId, policy),
    fresh: input.fresh,
    now: nowTs,
  });
  const catalog: ProviderModelCatalog = {
    models: merged.models,
    updatedAt: nowTs,
    materializationPolicy: policy,
  };
  writeProviderModelCatalog(input.providerId, catalog);
  // info 落库成功后重建内存索引，能力与成本解析立即可用
  rebuildDiscoveredRegistries();
  hydrated = true;
  clearProviderModelDiscoveryFailure(input.providerId, policy);
  return catalog;
}

/**
 * 拉取成功后的权威刷新点（缺省物化策略，兼容既有调用）
 *
 * @param providerId provider 标识
 * @param fresh 本次模型列表
 * @param now 当前时间戳
 * @returns 合并后的目录
 */
export function recordProviderModelDiscovery(
  providerId: string,
  fresh: ModelListItem[],
  now?: number,
): ProviderModelCatalog {
  return recordProviderModelDiscoveryForPolicy({ providerId, fresh, now });
}

/** 从全部持久化目录重建内存索引（清空后重放，避免已移除模型残留） */
function rebuildDiscoveredRegistries(): void {
  clearDiscoveredModelRegistry();
  clearDiscoveredPricingRegistry();
  const domain = readCatalogDomain();
  for (const providerValue of Object.values(domain)) {
    // info 同 provider 多策略行全部回放；模型 id 维度合并（后写覆盖同名）
    for (const value of Object.values(readPolicyMap(providerValue))) {
      const catalog = normalizeCatalog(value);
      if (!catalog) {
        continue;
      }
      for (const entry of catalog.models) {
        if (!entry.metadata) {
          continue;
        }
        registerDiscoveredModelMetadata(entry.id, entry.metadata);
        if (entry.metadata.pricing) {
          registerDiscoveredPricing(entry.id, entry.metadata.pricing);
        }
      }
    }
  }
}

/** 惰性重建内存索引（首次能力/成本解析时从持久化目录恢复） */
export function ensureProviderModelCatalogHydrated(): void {
  if (hydrated) {
    return;
  }
  hydrated = true;
  try {
    rebuildDiscoveredRegistries();
  } catch {
    // info 存储不可用时保持空索引，回退既有硬编码推断
  }
}

/** 测试钩子：重置索引重建标记 */
export function resetProviderModelCatalogHydrationForTest(): void {
  hydrated = false;
}

/** 目录条目转通用模型列表项（返回渲染层/回落读取用） */
export function catalogToModelItems(catalog: ProviderModelCatalog): ModelListItem[] {
  return catalog.models.map((entry) => ({
    id: entry.id,
    ...(entry.name !== undefined ? { name: entry.name } : {}),
    ...(entry.metadata !== undefined ? { metadata: entry.metadata } : {}),
  }));
}

/** 模型发现失败重试最小间隔（同一 provider + 策略） */
export const MODEL_DISCOVERY_RETRY_INTERVAL_MS = 60_000;

/** 模型发现失败记录 */
export interface ProviderModelDiscoveryFailure {
  /** provider 标识 */
  providerId: string;
  /** 物化策略 */
  materializationPolicy: string;
  /** 失败时间戳 */
  failedAt: number;
  /** 失败信息 */
  message: string;
}

/** 失败记录（进程内） */
const discoveryFailures = new Map<string, ProviderModelDiscoveryFailure>();

/** 在途发现（冷启动去重） */
const discoveryInFlight = new Map<string, Promise<ProviderModelCatalog>>();

/** 组装发现键 */
function discoveryKeyOf(providerId: string, materializationPolicy: string): string {
  return `${providerId}\u0000${materializationPolicy}`;
}

/** 记录发现失败（不触碰既有成功目录） */
export function recordProviderModelDiscoveryFailure(input: {
  /** provider 标识 */
  providerId: string;
  /** 物化策略 */
  materializationPolicy?: string;
  /** 失败信息 */
  message: string;
  /** 失败时间戳（缺省取系统时间） */
  now?: number;
}): ProviderModelDiscoveryFailure {
  const policy = normalizeModelMaterializationPolicy(input.materializationPolicy);
  const record: ProviderModelDiscoveryFailure = {
    providerId: input.providerId,
    materializationPolicy: policy,
    failedAt: input.now ?? Date.now(),
    message: input.message,
  };
  discoveryFailures.set(discoveryKeyOf(input.providerId, policy), record);
  return record;
}

/** 清除发现失败记录（成功刷新后调用） */
export function clearProviderModelDiscoveryFailure(
  providerId: string,
  materializationPolicy?: string,
): void {
  const policy = normalizeModelMaterializationPolicy(materializationPolicy);
  discoveryFailures.delete(discoveryKeyOf(providerId, policy));
}

/** 读取发现失败记录 */
export function getProviderModelDiscoveryFailure(input: {
  /** provider 标识 */
  providerId: string;
  /** 物化策略 */
  materializationPolicy?: string;
}): ProviderModelDiscoveryFailure | undefined {
  const policy = normalizeModelMaterializationPolicy(input.materializationPolicy);
  return discoveryFailures.get(discoveryKeyOf(input.providerId, policy));
}

/** 判断失败发现是否已到重试间隔 */
export function shouldRetryProviderModelDiscovery(input: {
  /** provider 标识 */
  providerId: string;
  /** 物化策略 */
  materializationPolicy?: string;
  /** 当前时间戳（缺省取系统时间） */
  now?: number;
  /** 重试间隔（缺省 60s） */
  intervalMs?: number;
}): boolean {
  const failure = getProviderModelDiscoveryFailure(input);
  if (!failure) {
    return false;
  }
  const now = input.now ?? Date.now();
  const interval = input.intervalMs ?? MODEL_DISCOVERY_RETRY_INTERVAL_MS;
  return now - failure.failedAt >= interval;
}

/**
 * 执行一次模型发现（同 provider + 策略单飞，冷启动不重复请求）
 *
 * 成功后按策略落库；失败只记录失败状态，不覆盖既有成功目录。
 *
 * @param input provider / 物化策略 / 发现函数 / 时间戳
 * @returns 合并后的目录
 */
export function discoverProviderModelCatalog(input: {
  /** provider 标识 */
  providerId: string;
  /** 物化策略 */
  materializationPolicy?: string;
  /** 实际发现函数 */
  discover: () => Promise<ModelListItem[]>;
  /** 落库时间戳（缺省取系统时间） */
  now?: number;
}): Promise<ProviderModelCatalog> {
  const policy = normalizeModelMaterializationPolicy(input.materializationPolicy);
  const key = discoveryKeyOf(input.providerId, policy);
  const existing = discoveryInFlight.get(key);
  if (existing) {
    return existing;
  }
  const pass = (async (): Promise<ProviderModelCatalog> => {
    try {
      const fresh = await input.discover();
      return recordProviderModelDiscoveryForPolicy({
        providerId: input.providerId,
        materializationPolicy: policy,
        fresh,
        now: input.now,
      });
    } catch (error) {
      // info 失败不写目录，仅记录失败状态供后续重试
      recordProviderModelDiscoveryFailure({
        providerId: input.providerId,
        materializationPolicy: policy,
        message: error instanceof Error ? error.message : String(error),
        now: input.now,
      });
      throw error;
    } finally {
      discoveryInFlight.delete(key);
    }
  })();
  discoveryInFlight.set(key, pass);
  return pass;
}

/**
 * 仅在失败且到达重试间隔时重跑发现
 *
 * @param input provider / 物化策略 / 发现函数 / 时间戳 / 间隔
 * @returns 重试结果；未到期返回 undefined
 */
export function retryProviderModelDiscovery(input: {
  /** provider 标识 */
  providerId: string;
  /** 物化策略 */
  materializationPolicy?: string;
  /** 实际发现函数 */
  discover: () => Promise<ModelListItem[]>;
  /** 当前时间戳 */
  now?: number;
  /** 重试间隔 */
  intervalMs?: number;
}): Promise<ProviderModelCatalog> | undefined {
  if (!shouldRetryProviderModelDiscovery(input)) {
    return undefined;
  }
  return discoverProviderModelCatalog(input);
}

/** 重置发现协调状态（测试用） */
export function resetProviderModelDiscoveryCoordinatorForTest(): void {
  discoveryFailures.clear();
  discoveryInFlight.clear();
}
