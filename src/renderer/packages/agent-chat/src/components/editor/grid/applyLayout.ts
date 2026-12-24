/**
 * applyLayout：按预设 EditorPartLayout 重建分组网格（布局预设命令的纯算法支撑）。
 * 语义：现有组按前序顺序迁入新叶（不足补新组、多余保留在池由服务层合并），份额均分。
 */

import type { GridBranch, GridLeaf, GridNode, GridOrientation } from './gridModel';

/** 编辑器布局描述（嵌套即网格；叶为空对象） */
export interface EditorPartLayout {
	/** 本层子节点排列方向 */
	orientation: GridOrientation;
	/** 子节点：嵌套布局或空对象（叶） */
	groups: Array<EditorPartLayout | Record<string, never>>;
}

/** 递归收集叶 id（前序，测试与服务层共用） */
export function collectLeafIds(branch: GridBranch, out: string[]): void {
	for (const c of branch.children) {
		if (c.type === 'leaf') out.push(c.id);
		else collectLeafIds(c, out);
	}
}

/** 生成下一个未占用叶 id（g2、g3…向后探到未用序号） */
export function nextLeafId(existing: Set<string>): string {
	let n = existing.size + 1;
	while (existing.has(`g${n}`)) n += 1;
	return `g${n}`;
}

/**
 * 按布局描述重建网格：
 * 1. 前序收集现有组 id → 2. 按预设结构分配叶位（现有组保序迁入，不足补新组）→ 3. 份额均分。
 * 返回新树；预设叶多于现有组时补新空组（与重建语义一致，组状态由服务层初始化）。
 */
export function applyEditorLayout(root: GridBranch, layout: EditorPartLayout): GridBranch {
	// 现有组按前序收集（保持组排序感知）
	const existingIds: string[] = [];
	collectLeafIds(root, existingIds);
	const known = new Set(existingIds);

	/** 递归构造目标树；按需消耗现有组 id，不足补新 id */
	const buildRoot = (node: EditorPartLayout, size: number): GridBranch => {
		const each = size / node.groups.length;
		const children: GridNode[] = [];
		for (const g of node.groups) {
			if ('orientation' in g) {
				children.push(buildRoot(g as EditorPartLayout, each));
			} else {
				const id = existingIds.shift() ?? nextLeafId(known);
				known.add(id);
				const leaf: GridLeaf = { type: 'leaf', id, size: each };
				children.push(leaf);
			}
		}
		return { type: 'branch', orientation: node.orientation, size, children };
	};

	return buildRoot(layout, 1);
}
