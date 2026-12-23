/**
 * 模型评分名称归一：把不同供应商与路由写法折叠到同一比对键。
 */

/** 末尾路由/推理标签（可重复叠加） */
const ROUTE_TAG_PATTERN = /(?::(?:\d+|cloud|latest|batch|exacto|nitro|floor|online|extended|beta|thinking|free|tee|maas))+$/;
/** 末尾路由包装后缀 */
const ROUTE_SUFFIX_PATTERN = /-(?:tee|maas)$/;
/** 末尾版本尾（如 -v1:0） */
const VERSION_TAIL_PATTERN = /-v\d+(?::\d+)?$/;
/** 前置点号命名空间 */
const DOTTED_NAMESPACE_PATTERN = /^[a-z][a-z-]*\./;
/** 日期快照后缀 */
const SNAPSHOT_SUFFIX_PATTERN = /-(?:\d{8}|\d{4}-\d{2}-\d{2}|\d{4})$/;

/** 按是否剥离点号命名空间生成归一键 */
function normalize(raw: string, stripDottedNamespaces: boolean): string {
	let key = raw.trim().toLowerCase();
	if (!key) {
		return '';
	}
	key = key.replace(/\s*\[[^\]]*\]\s*$/g, '').trim();
	const lastSlash = key.lastIndexOf('/');
	if (lastSlash >= 0) {
		key = key.slice(lastSlash + 1);
	}
	key = key.replace(ROUTE_TAG_PATTERN, '');
	key = key.replace(ROUTE_SUFFIX_PATTERN, '').replace(VERSION_TAIL_PATTERN, '');
	if (stripDottedNamespaces) {
		while (DOTTED_NAMESPACE_PATTERN.test(key)) {
			const next = key.replace(DOTTED_NAMESPACE_PATTERN, '');
			if (!next) {
				break;
			}
			key = next;
		}
	}
	return key.replace(/[.:]/g, '-').replace(/-+/g, '-').replace(/^-+|-+$/g, '');
}

/** 将模型名归一为查询键（同时剥离点号命名空间） */
export function normalizeModelScoreKey(raw: string): string {
	return normalize(raw, true);
}

/** 生成一个模型名的多个查询候选（先完整点号写法，后剥离命名空间） */
export function modelScoreKeyCandidates(raw: string): string[] {
	const candidates = [normalize(raw, false), normalize(raw, true)].filter((key, index, list) => key && list.indexOf(key) === index);
	return candidates;
}

/** 若键是日期快照，则返回去掉日期后的基础键 */
export function snapshotBaseOf(key: string): string | undefined {
	const base = key.replace(SNAPSHOT_SUFFIX_PATTERN, '');
	return base !== key && base.length > 0 ? base : undefined;
}
