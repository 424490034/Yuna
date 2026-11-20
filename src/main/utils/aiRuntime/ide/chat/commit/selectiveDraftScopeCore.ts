/**
 * 草稿作用域解析：默认调用方及其子代理，也可指定 self / * / 代理 id。
 */

/** 范围选择：undefined 为调用方及子代理；self / * / 代理 id 或列表 */
export type ScopeSpec = string | readonly string[] | undefined;

/** 代理树中 roots 可达的代理（含 roots 自身） */
function subtree(roots: Iterable<string>, children: Map<string, string[]>): Set<string> {
	const result = new Set<string>();
	const pending = [...roots];
	for (let id = pending.pop(); id !== undefined; id = pending.pop()) {
		if (result.has(id)) {
			continue;
		}
		result.add(id);
		pending.push(...(children.get(id) ?? []));
	}
	return result;
}

/** 解析范围；未知代理 id 抛出 */
export function resolveScope(
	spec: ScopeSpec,
	caller: string,
	parents: Map<string, string | undefined>,
): Set<string> {
	const children = new Map<string, string[]>();
	for (const [id, parent] of parents) {
		if (parent === undefined) {
			continue;
		}
		const siblings = children.get(parent);
		if (siblings) {
			siblings.push(id);
		} else {
			children.set(parent, [id]);
		}
	}
	if (spec === undefined) {
		return subtree([caller], children);
	}
	if (spec === 'self') {
		return new Set([caller]);
	}
	if (spec === '*') {
		return new Set([caller, ...parents.keys()]);
	}
	const ids = typeof spec === 'string' ? [spec] : spec;
	for (const id of ids) {
		if (id !== caller && !parents.has(id)) {
			const known = [...parents.keys()].join(', ') || 'none';
			throw new Error(`Unknown agent "${id}"; agents with recorded changes: ${known}`);
		}
	}
	return subtree(ids, children);
}
