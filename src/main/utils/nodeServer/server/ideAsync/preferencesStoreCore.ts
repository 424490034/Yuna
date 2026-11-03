/**
 * preferencesStoreCore — IDE 通用偏好键值存储核心。
 *
 * 主进程 electron-store 为唯一真源；渲染层原 localStorage 键值在启动水合时迁移至此。
 * 键保持原样（扁平存储），值必须可 JSON 序列化。
 */
import { StoreStorageKey } from '../../../../consts';
import { getIdeYunaSettingsStore } from '../../../aiRuntime/ide/chat/ideYunaSettingsStore';

/** 读取全部偏好（非对象或缺失时返回空对象） */
export function readPreferences(): Record<string, unknown> {
	const raw = getIdeYunaSettingsStore().get(StoreStorageKey.IdeYunaPreferencesStore);
	return raw && typeof raw === 'object' && !Array.isArray(raw)
		? { ...(raw as Record<string, unknown>) }
		: {};
}

/** 读取单个偏好（缺失返回 undefined） */
export function readPreference<T = unknown>(key: string): T | undefined {
	const value = readPreferences()[key];
	return value as T | undefined;
}

/** 合并写入偏好（浅合并；返回写入后的完整快照） */
export function writePreferences(values: Record<string, unknown>): Record<string, unknown> {
	const next = { ...readPreferences(), ...values };
	getIdeYunaSettingsStore().set(StoreStorageKey.IdeYunaPreferencesStore, next);
	return next;
}

/** 删除指定偏好键（返回删除后的完整快照） */
export function removePreferences(keys: readonly string[]): Record<string, unknown> {
	const current = readPreferences();
	let changed = false;
	for (const key of keys) {
		if (Object.prototype.hasOwnProperty.call(current, key)) {
			delete current[key];
			changed = true;
		}
	}
	if (changed) {
		getIdeYunaSettingsStore().set(StoreStorageKey.IdeYunaPreferencesStore, current);
	}
	return current;
}

/** 清空偏好存储（测试用） */
export function clearPreferencesForTests(): void {
	getIdeYunaSettingsStore().delete(StoreStorageKey.IdeYunaPreferencesStore);
}
