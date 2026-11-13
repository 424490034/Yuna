// info 设置全局层持久后端：以 electron-store 快照为真源，点分 id 直映射嵌套键
import { getIdeYunaSettingsStore } from '../chat/ideYunaSettingsStore';
import { StoreStorageKey } from '../../../../consts';
import { allSettings, type SettingHandle } from './settingsRegistryCore';
import { prepareSettingValue, tryPrepareSettingValue } from './settingsValueGuardCore';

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

// info 已告警的非法值指纹：设置 id → 值摘要（同值只告警一次）
const invalidValueWarnings = new Map<string, string>();

// info 值指纹（对象按键稳定序列化；凭证不落原文）
function valueFingerprint(handle: SettingHandle, value: unknown): string {
  if (handle.isCredential) {
    return '<redacted>';
  }
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

// info 非法值告警（同 id 同值仅一次；加载失败不阻塞）
function warnInvalidOnce(handle: SettingHandle, value: unknown, reason: string): void {
  const fingerprint = valueFingerprint(handle, value);
  if (invalidValueWarnings.get(handle.id) === fingerprint) {
    return;
  }
  invalidValueWarnings.set(handle.id, fingerprint);
  console.warn(`[settings] ignoring invalid value for ${handle.id}: ${reason}`);
}

// info 读取全局层快照（归一化 + 校验；非法值告警后跳过，回落默认值）
export function readGlobalSettingsLayer(): Map<string, unknown> {
  const root = readRoot();
  const layer = new Map<string, unknown>();
  for (const handle of allSettings()) {
    const value = nestedGet(root, handle.segments);
    if (value === undefined) {
      continue;
    }
    const prepared = tryPrepareSettingValue(handle.definition, value);
    if (!prepared.ok) {
      warnInvalidOnce(handle, value, prepared.error.message);
      continue;
    }
    invalidValueWarnings.delete(handle.id);
    layer.set(handle.id, prepared.value);
  }
  return layer;
}

// info 持久化单项设置（归一化 + 校验后点分 id 嵌套写入，electron-store 立即落盘）
export function persistGlobalSetting(handle: SettingHandle, value: unknown): void {
  const prepared = prepareSettingValue(handle.definition, value);
  const root = readRoot();
  getIdeYunaSettingsStore().set(StoreStorageKey.IdeYunaSettingsStore, nestedSet(root, handle.segments, prepared));
}

// info 清空设置快照（测试用）
export function clearGlobalSettingsStoreForTests(): void {
  invalidValueWarnings.clear();
  getIdeYunaSettingsStore().delete(StoreStorageKey.IdeYunaSettingsStore);
}
