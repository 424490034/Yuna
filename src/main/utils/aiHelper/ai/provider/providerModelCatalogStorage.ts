// info 模型目录独立存储：从设置大对象拆出到独立 electron-store，避免每次目录写入重写整份设置（降低写放大）
import Store from 'electron-store';
import { StoreStorageKey } from '../../../../consts';
import { getIdeYunaSettingsStore } from '../../../aiRuntime/ide/chat/ideYunaSettingsStore';

// info globalThis 挂载键（跨 chunk 共享同一模型目录存储实例）
export const MODEL_CATALOG_STORE_GLOBAL_KEY = '__yuna_ide_model_catalog_store__';

// info 独立存储内的目录根键
const CATALOG_STORE_ROOT_KEY = 'providerModelCatalog';

// info 旧版设置大对象中的目录域键（只读兜底与一次性迁移来源）
const LEGACY_SETTINGS_DOMAIN_KEY = 'providerModelCatalog';

// info globalThis 容器形状（避免宽松索引访问）
interface ModelCatalogGlobalContainer {
  [MODEL_CATALOG_STORE_GLOBAL_KEY]?: Store<Record<string, unknown>>;
}

/** 判断值是否为普通对象（排除数组与 null） */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 获取模型目录独立 electron-store 进程级单例（首次调用创建并挂载 globalThis） */
export function getProviderModelCatalogStore(): Store<Record<string, unknown>> {
  const container = globalThis as unknown as ModelCatalogGlobalContainer;
  if (!container[MODEL_CATALOG_STORE_GLOBAL_KEY]) {
    container[MODEL_CATALOG_STORE_GLOBAL_KEY] = new Store<Record<string, unknown>>({
      name: 'ide-yuna-model-catalog',
    });
  }
  return container[MODEL_CATALOG_STORE_GLOBAL_KEY];
}

/** 读取旧版设置大对象中的目录域（仅用于迁移兜底，缺失/非法返回空对象） */
function readLegacyCatalogDomain(): Record<string, unknown> {
  try {
    const root = getIdeYunaSettingsStore().get(StoreStorageKey.IdeYunaSettingsStore) as
      | Record<string, unknown>
      | undefined;
    const domain = root?.[LEGACY_SETTINGS_DOMAIN_KEY];
    return isPlainObject(domain) ? domain : {};
  } catch {
    return {};
  }
}

/**
 * 读取目录域映射（providerId → 未知值）。
 * 独立存储非空时直接返回；为空且旧版设置域有数据时一次性迁移到独立存储后返回。
 */
export function readCatalogDomainFromStore(): Record<string, unknown> {
  try {
    const current = getProviderModelCatalogStore().get(CATALOG_STORE_ROOT_KEY);
    if (isPlainObject(current) && Object.keys(current).length > 0) {
      return current;
    }
  } catch {
    // info 独立存储不可用时继续尝试旧版设置域兜底
  }
  const legacy = readLegacyCatalogDomain();
  if (Object.keys(legacy).length > 0) {
    try {
      // info 一次性迁移：把旧版目录域复制到独立存储，旧域只读保留以备回退
      getProviderModelCatalogStore().set(CATALOG_STORE_ROOT_KEY, legacy);
    } catch {
      // info 迁移落库失败不阻断读取，本次直接使用旧版数据
    }
  }
  return legacy;
}

/** 写入目录域映射（只写独立存储，不再触碰设置大对象，彻底消除目录写入放大） */
export function writeCatalogDomainToStore(domain: Record<string, unknown>): void {
  getProviderModelCatalogStore().set(CATALOG_STORE_ROOT_KEY, domain);
}

/** 清空模型目录数据（重置 IDE 数据目录时调用，保留存储实例） */
export function clearProviderModelCatalogData(): void {
  try {
    getProviderModelCatalogStore().clear();
  } catch {
    // info 存储不可用时静默，不阻断重置主流程
  }
}

/** 重置模型目录独立存储单例（测试用） */
export function resetProviderModelCatalogStorageForTest(): void {
  const container = globalThis as unknown as ModelCatalogGlobalContainer;
  delete container[MODEL_CATALOG_STORE_GLOBAL_KEY];
}
