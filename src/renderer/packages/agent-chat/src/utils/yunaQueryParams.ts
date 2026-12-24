/**
 * 独立窗口打开参数读取工具。
 * 兼容 search 段（Electron 独立窗口）与 hash 段（HashRouter 场景
 * ide.html#/yuna?terminalWindow=1），独立窗口的路径类种子参数（如 projectPath）依赖此模块。
 */

/** 查询参数数据源（缺省取当前窗口，单测可注入固定值） */
export type YunaQuerySource = {
	/** search 段（可含前导 ?） */
	search: string;
	/** hash 段（可能形如 #/yuna?key=value） */
	hash: string;
};

/**
 * 解析查询参数数据源：显式传入优先，否则取当前窗口（无 window 环境回退空串）
 */
function resolveQuerySource(source?: YunaQuerySource): YunaQuerySource {
	if (source) {
		return source;
	}
	if (typeof window === 'undefined') {
		return { search: '', hash: '' };
	}
	return { search: window.location.search || '', hash: window.location.hash || '' };
}

/**
 * 读取字符串型打开参数：先 search 段、后 hash 段，未命中返回空串
 * @param key 参数名
 * @param source 查询参数数据源，缺省取当前窗口
 */
export function readYunaQueryText(key: string, source?: YunaQuerySource): string {
	try {
		const { search, hash } = resolveQuerySource(source);
		const fromSearch = new URLSearchParams(search).get(key);
		if (fromSearch) {
			return fromSearch;
		}
		const queryIdx = hash.indexOf('?');
		if (queryIdx >= 0) {
			const fromHash = new URLSearchParams(hash.slice(queryIdx + 1)).get(key);
			if (fromHash) {
				return fromHash;
			}
		}
	} catch {
		/* ignore */
	}
	return '';
}

/**
 * 读取布尔型打开参数：search 段或 hash 段取到 '1' 即为真
 * @param key 参数名
 * @param source 查询参数数据源，缺省取当前窗口
 */
export function readYunaQueryFlag(key: string, source?: YunaQuerySource): boolean {
	try {
		const { search, hash } = resolveQuerySource(source);
		if (new URLSearchParams(search).get(key) === '1') {
			return true;
		}
		const queryIdx = hash.indexOf('?');
		return queryIdx >= 0 && new URLSearchParams(hash.slice(queryIdx + 1)).get(key) === '1';
	} catch {
		return false;
	}
}
