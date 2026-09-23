/**
 * promptCatalogStore — 提示词覆盖磁盘读取（settings 快照 promptCatalog.overrides）
 *
 * 独立薄层：builtinPromptCatalog 保持解析纯度（覆盖由调用方注入），
 * 本模块负责从 settings store 直读覆盖映射（形状守卫，损坏条目忽略）。
 */
import { StoreStorageKey } from '../../../../consts';
import { settingsStore, readIdeSettingsFromDisk } from '../../../nodeServer/server/ideAsync/settingsRpc';
import type { PromptOverrideMap } from './builtinPromptCatalog';

/** 形状守卫读取覆盖映射（磁盘直读；损坏条目忽略不抛错） */
export function readPromptOverridesSafe(): PromptOverrideMap {
  const snapshot = readIdeSettingsFromDisk();
  const raw = snapshot?.promptCatalog as Record<string, unknown> | undefined;
  const overrides = raw?.overrides;
  if (!overrides || typeof overrides !== 'object' || Array.isArray(overrides)) {
    return {};
  }
  const out: PromptOverrideMap = {};
  for (const [key, entry] of Object.entries(overrides as Record<string, unknown>)) {
    const rec = entry as { text?: unknown; baseVersion?: unknown; updatedAt?: unknown };
    if (
      rec &&
      typeof rec === 'object' &&
      typeof rec.text === 'string' &&
      typeof rec.baseVersion === 'number'
    ) {
      out[key] = {
        text: rec.text,
        baseVersion: rec.baseVersion,
        updatedAt: typeof rec.updatedAt === 'number' ? rec.updatedAt : 0,
      };
    }
  }
  return out;
}

/** 覆盖条目写入/清除的兜底访问（测试探针用；正常运行不读 store 实例） */
export function promptCatalogStoreProbe(): { hasStore: boolean } {
  return { hasStore: !!settingsStore.get(StoreStorageKey.IdeYunaSettingsStore) };
}
