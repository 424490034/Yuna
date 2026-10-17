// info 设置全局层持久后端：以 electron-store 快照为真源，点分 id 直映射嵌套键
import { getIdeYunaSettingsStore } from '../chat/ideYunaSettingsStore';
import { StoreStorageKey } from '../../../../consts';
import { allSettings, type SettingHandle } from './settingsRegistryCore';

// info 读取设置快照根对象（IdeYunaSettingsStore 键下；非对象回退空）
function readRoot(): Record<string, unknown> {
  const snapshot = getIdeYunaSettingsStore().get(StoreStorageKey.IdeYunaSettingsStore);
  return snapshot && typeof snapshot === 'object' && !Array.isArray(snapshot)
    ? (snapshot as Record<string, unknown>)
    : {};
}

// info 按段取嵌套值（任一层缺失/非对象返回 undefined）
function nestedGet(root: Record<string, unknown>, segments: readonly string[]): unknown {
  let cursor: unknown = root;
  for (const segment of segments) {
    if (!cursor || typeof cursor !== 'object' || Array.isArray(cursor)) {
      return undefined;
    }
    cursor = (cursor as Record<string, unknown>)[segment];
  }
  return cursor;
}

// info 按段写嵌套值（途经非对象层时补建对象；不改动原快照，返回新根）
function nestedSet(
  root: Record<string, unknown>,
  segments: readonly string[],
  value: unknown,
): Record<string, unknown> {
  const next: Record<string, unknown> = { ...root };
  let cursor = next;
  for (let index = 0; index < segments.length - 1; index += 1) {
    const segment = segments[index];
    const child = cursor[segment];
    const childObject =
      child && typeof child === 'object' && !Array.isArray(child)
        ? { ...(child as Record<string, unknown>) }
        : {};
    cursor[segment] = childObject;
    cursor = childObject;
  }
  cursor[segments[segments.length - 1]] = value;
  return next;
}

// info 读取全局层快照（已注册设置项 → 已持久化值；未持久化项跳过）
export function readGlobalSettingsLayer(): Map<string, unknown> {
  const root = readRoot();
  const layer = new Map<string, unknown>();
  for (const handle of allSettings()) {
    const value = nestedGet(root, handle.segments);
    if (value !== undefined) {
      layer.set(handle.id, value);
    }
  }
  return layer;
}

// info 持久化单项设置（点分 id 嵌套写入 store，electron-store 立即落盘）
export function persistGlobalSetting(handle: SettingHandle, value: unknown): void {
  const root = readRoot();
  getIdeYunaSettingsStore().set(StoreStorageKey.IdeYunaSettingsStore, nestedSet(root, handle.segments, value));
}

// info 清空设置快照（测试用）
export function clearGlobalSettingsStoreForTests(): void {
  getIdeYunaSettingsStore().delete(StoreStorageKey.IdeYunaSettingsStore);
}
