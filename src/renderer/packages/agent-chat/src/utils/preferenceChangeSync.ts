/**
 * preferenceChangeSync — 偏好变更事件派发与主进程广播订阅。
 */
import { CustomEventName } from '../vendor/renderer/packages/ide/src/consts/event';

/** 偏好变更广播通道（与主进程一致） */
const PREFERENCES_CHANGED_CHANNEL = 'yuna-shell:preferencesChanged';

/** 偏好缓存最小操作面 */
export interface PreferenceCacheAdapter {
	has(key: string): boolean;
	get(key: string): unknown;
	set(key: string, value: unknown): void;
	delete(key: string): void;
}

/** 预加载 IPC 桥接最小形状 */
type PreferencesIpcBridge = {
	on?: (channel: string, listener: (...args: unknown[]) => void) => () => void;
};

/** 读取预加载 IPC 桥接 */
function getPreferencesIpcBridge(): PreferencesIpcBridge | undefined {
	if (typeof window === 'undefined') {
		return undefined;
	}
	const bridge = (window as unknown as { electron?: { ipcRenderer?: PreferencesIpcBridge } }).electron;
	return bridge?.ipcRenderer;
}

/** 派发单键变更事件（兼容原生 storage 监听与自定义 STORAGE 监听） */
export function dispatchPreferenceChange(key: string, value: unknown): void {
	const serialized = value === undefined ? null : JSON.stringify(value);
	try {
		window.dispatchEvent(
			new StorageEvent('storage', {
				key,
				oldValue: null,
				newValue: serialized,
				storageArea: null,
			}),
		);
	} catch {
		// info 构造失败时仅保留自定义事件
	}
	try {
		window.dispatchEvent(
			new CustomEvent(CustomEventName.Storage, { detail: { key, newValue: value } }),
		);
	} catch {
		// info 事件派发失败不影响数据
	}
}

/** 判定两个偏好值是否等价（序列化失败时退化为引用比较） */
function isSamePreferenceValue(left: unknown, right: unknown): boolean {
	try {
		return JSON.stringify(left) === JSON.stringify(right);
	} catch {
		return left === right;
	}
}

/** 应用远端广播的偏好变更 */
export function applyRemotePreferenceChange(payload: unknown, cache: PreferenceCacheAdapter): void {
	if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
		return;
	}
	const record = payload as { values?: unknown; removed?: unknown };
	if (record.values && typeof record.values === 'object' && !Array.isArray(record.values)) {
		for (const [key, value] of Object.entries(record.values as Record<string, unknown>)) {
			// info 同一窗口写入会收到自身广播：值未变化时跳过，避免重复事件
			if (cache.has(key) && isSamePreferenceValue(cache.get(key), value)) {
				continue;
			}
			cache.set(key, value);
			dispatchPreferenceChange(key, value);
		}
	}
	if (Array.isArray(record.removed)) {
		for (const key of record.removed) {
			if (typeof key !== 'string' || !cache.has(key)) {
				continue;
			}
			cache.delete(key);
			dispatchPreferenceChange(key, undefined);
		}
	}
}

/** 订阅主进程偏好变更广播（仅 Electron 环境；只注册一次） */
export function subscribePreferenceChanges(cache: PreferenceCacheAdapter): void {
	const bridge = getPreferencesIpcBridge();
	if (!bridge?.on) {
		return;
	}
	bridge.on(PREFERENCES_CHANGED_CHANNEL, (payload) => {
		applyRemotePreferenceChange(payload, cache);
	});
}
