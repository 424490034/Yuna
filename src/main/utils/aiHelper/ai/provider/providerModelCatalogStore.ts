// info Provider 模型目录权威缓存存储：ide-yuna-settings electron-store 的 providerModelCatalog 域
// info 沿用既有设置存储链路（getIdeYunaSettingsStore 进程级单例），不新建存储层

import { StoreStorageKey } from '../../../../consts';
import { getIdeYunaSettingsStore } from '../../../aiRuntime/ide/chat/ideYunaSettingsStore';
import type { ModelListItem } from './listModels';
import {
  mergeProviderModelCatalog,
  normalizeCatalog,
  type ProviderModelCatalog,
} from './providerModelCatalogCore';

/** 目录域键（settings store 顶层键，域值为 providerId → 目录映射） */
const CATALOG_DOMAIN_KEY = 'providerModelCatalog';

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

/** 读取指定 provider 的权威目录（无缓存或形状非法返回 undefined） */
export function readProviderModelCatalog(providerId: string): ProviderModelCatalog | undefined {
  return normalizeCatalog(readCatalogDomain()[providerId]);
}

/** 将目录写入域映射（整体读改写，与设置写入同一串行链路） */
function writeProviderModelCatalog(providerId: string, catalog: ProviderModelCatalog): void {
  const root = getIdeYunaSettingsStore().get(
    StoreStorageKey.IdeYunaSettingsStore,
  ) as Record<string, unknown> | undefined;
  const next = { ...(root ?? {}) };
  next[CATALOG_DOMAIN_KEY] = { ...readCatalogDomain(), [providerId]: catalog };
  getIdeYunaSettingsStore().set(StoreStorageKey.IdeYunaSettingsStore, next);
}

/**
 * 拉取成功后的权威刷新点：合并落库并返回新目录
 *
 * @param providerId provider 标识（缓存键）
 * @param fresh 本次拉取到的模型列表
 * @param now 当前时间戳（缺省取系统时间，测试注入用）
 */
export function recordProviderModelDiscovery(
  providerId: string,
  fresh: ModelListItem[],
  now?: number,
): ProviderModelCatalog {
  const nowTs = now ?? Date.now();
  const merged = mergeProviderModelCatalog({
    previous: readProviderModelCatalog(providerId),
    fresh,
    now: nowTs,
  });
  const catalog: ProviderModelCatalog = { models: merged.models, updatedAt: nowTs };
  writeProviderModelCatalog(providerId, catalog);
  return catalog;
}

/** 目录条目转通用模型列表项（返回渲染层/回落读取用） */
export function catalogToModelItems(catalog: ProviderModelCatalog): ModelListItem[] {
  return catalog.models.map((entry) => ({
    id: entry.id,
    ...(entry.name !== undefined ? { name: entry.name } : {}),
  }));
}
