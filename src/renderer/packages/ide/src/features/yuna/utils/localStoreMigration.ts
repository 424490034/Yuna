/**
 * localStoreMigration — 历史 localStorage 偏好一次性迁移读取与清理。
 */

/** 历史 localStorage 迁移键前缀（仅迁移 IDE 自身命名空间，避免误伤同口径应用数据） */
const LEGACY_KEY_PREFIXES = ['yuna', 'void-shell:', 'async.', 'YUNA_', 'ASYNC_', 'yuanx:'];

/** 历史 localStorage 迁移精确键（IDE 本地存储枚举项 + 浏览器 mock 配置） */
const LEGACY_KEY_EXACT = new Set(['yuna-browser-config']);

/** 判定历史 localStorage 键是否属于 IDE 命名空间 */
function isLegacyPreferenceKey(key: string): boolean {
	if (LEGACY_KEY_EXACT.has(key)) {
		return true;
	}
	return LEGACY_KEY_PREFIXES.some((prefix) => key.startsWith(prefix));
}

/** 读取历史 localStorage 值（一次性迁移源；不可用时返回空对象） */
export function readLegacyPreferenceValues(): Record<string, unknown> {
	const out: Record<string, unknown> = {};
	if (typeof window === 'undefined') {
		return out;
	}
	try {
		const storage = window.localStorage;
		for (let index = 0; index < storage.length; index += 1) {
			const key = storage.key(index);
			if (!key || !isLegacyPreferenceKey(key)) {
				continue;
			}
			const raw = storage.getItem(key);
			if (raw === null) {
				continue;
			}
			try {
				out[key] = JSON.parse(raw) as unknown;
			} catch {
				out[key] = raw;
			}
		}
	} catch {
		// info 隐私模式/存储不可用：跳过迁移
	}
	return out;
}

/** 删除已迁移的历史 localStorage 键 */
export function removeLegacyPreferenceKeys(keys: readonly string[]): void {
	if (typeof window === 'undefined' || keys.length === 0) {
		return;
	}
	try {
		for (const key of keys) {
			window.localStorage.removeItem(key);
		}
	} catch {
		// info 删除失败不影响内存缓存可用性
	}
}
