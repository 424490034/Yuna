/**
 * SCM Graph 引用集合：从已加载提交聚合去重并按类型排序。
 */

import type { GraphCommitRef } from '../../../../types/scmGraph';
import type { GraphItem, GraphRef } from './types';

/** 引用排序：分支 → 远端 → 标签 */
const REF_ORDER: Record<GraphCommitRef['kind'], number> = { branch: 0, remote: 1, tag: 2 };

/** 从已加载提交收集引用集合 */
export function collectRefs(items: readonly GraphItem[]): GraphRef[] {
	const map = new Map<string, GraphRef>();
	for (const item of items) {
		for (const ref of item.commit.refs) {
			const key = `${ref.kind}:${ref.name}`;
			if (!map.has(key)) {
				map.set(key, { ...ref });
			}
		}
	}
	return Array.from(map.values()).sort(
		(a, b) => REF_ORDER[a.kind] - REF_ORDER[b.kind] || a.name.localeCompare(b.name),
	);
}
