/**
 * deleteFocus — 删除后的焦点回退解析（纯函数）。
 *
 * 优先落在被删行的下一个兄弟行；没有时回退到父目录；父目录不存在则返回 null。
 */

import { buildExpandedKey, type ExplorerRow } from './flattenRows';

/**
 * 解析删除后的焦点行 key。
 * @param rows 当前可见行
 * @param targetKeys 被删除行的 key 集合
 */
export function resolveDeleteFocus(rows: ExplorerRow[], targetKeys: ReadonlySet<string>): string | null {
	/** 首个目标行索引 */
	const firstIndex = rows.findIndex((row) => targetKeys.has(row.key));
	if (firstIndex < 0) {
		return null;
	}
	/** 首个目标行（焦点回退基准） */
	const anchor = rows[firstIndex];
	/** 被删目录前缀（根行不存在） */
	const prefix = anchor.node.rel === '' ? '' : `${anchor.node.rel}/`;
	for (let index = firstIndex + 1; index < rows.length; index += 1) {
		const row = rows[index];
		// info 被删行与同根被删目录的后代跳过
		if (
			targetKeys.has(row.key) ||
			(prefix !== '' && row.node.rootKey === anchor.node.rootKey && row.node.rel.startsWith(prefix))
		) {
			continue;
		}
		// info 下一兄弟：焦点落在该行；否则回退父目录
		if (row.node.parent === anchor.node.parent) {
			return row.key;
		}
		break;
	}
	if (anchor.node.parent) {
		return buildExpandedKey(anchor.node.parent.rootKey, anchor.node.parent.rel);
	}
	return null;
}
