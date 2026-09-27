/**
 * Grid 视图树纯算法：分支/叶节点、方向、尺寸策略、增删移/邻居/尺寸调整/均分。
 * 实现 delta spec 的视图树语义（分支/叶/方向/尺寸策略/序列化，见 specs/ide-editor-groups/spec.md）。
 * 全部操作不可变：返回新树，不修改入参。
 */

/** 网格方向：horizontal=子节点左右排列，vertical=上下排列 */
export type GridOrientation = 'horizontal' | 'vertical';

/** 拆分方向（语义：新视图出现在参考视图的该方向） */
export type GroupDirection = 'up' | 'down' | 'left' | 'right';

/** 尺寸策略：distribute=均分 / split=对半 / auto=自适应（当前与 split 同义） */
export type Sizing = 'distribute' | 'split' | 'auto';

/** 叶节点：编辑器分组挂载点，size 为相对份数（兄弟归一后即占比） */
export interface GridLeaf {
	type: 'leaf';
	id: string;
	size: number;
}

/** 分支节点：同 orientation 的子节点容器 */
export interface GridBranch {
	type: 'branch';
	orientation: GridOrientation;
	size: number;
	children: GridNode[];
}

export type GridNode = GridLeaf | GridBranch;

/** 叶最小像素尺寸（拖拽钳制用） */
export const MIN_LEAF_SIZE_PX = 120;

/** 创建单叶水平根网格 */
export function createGrid(leafId: string): GridBranch {
	return {
		type: 'branch',
		orientation: 'horizontal',
		size: 1,
		children: [{ type: 'leaf', id: leafId, size: 1 }],
	};
}

/** 方向是否为垂直语义（up/down） */
function isVerticalDirection(d: GroupDirection): boolean {
	return d === 'up' || d === 'down';
}

/** 方向对应的 branch orientation：left/right → horizontal，up/down → vertical */
function orientationOfDirection(d: GroupDirection): GridOrientation {
	return isVerticalDirection(d) ? 'vertical' : 'horizontal';
}

/** 方向是否为负向插入（新节点排在参考节点之前） */
function isNegativeDirection(d: GroupDirection): boolean {
	return d === 'up' || d === 'left';
}

/** 按 id 深度优先查找节点 */
export function findNode(root: GridBranch, id: string): GridNode | null {
	for (const child of root.children) {
		if (child.type === 'leaf') {
			if (child.id === id) return child;
		} else {
			const hit = findNode(child, id);
			if (hit) return hit;
		}
	}
	return null;
}

/** 查找叶到根的 children 索引路径（如 [0,1] 表示根 children[0].children[1]） */
export function findLeafPath(root: GridBranch, leafId: string): number[] | null {
	const walk = (branch: GridBranch, path: number[]): number[] | null => {
		for (let i = 0; i < branch.children.length; i++) {
			const c = branch.children[i];
			if (c.type === 'leaf') {
				if (c.id === leafId) return [...path, i];
			} else {
				const sub = walk(c, [...path, i]);
				if (sub) return sub;
			}
		}
		return null;
	};
	return walk(root, []);
}

/** 深拷贝树 */
function cloneBranch(branch: GridBranch): GridBranch {
	return {
		...branch,
		children: branch.children.map((c) => (c.type === 'leaf' ? { ...c } : cloneBranch(c))),
	};
}

/** 沿路径取节点（path 为空返回根） */
function nodeAtPath(root: GridBranch, path: number[]): GridNode {
	let node: GridNode = root;
	for (const i of path) {
		const b = node as GridBranch;
		node = b.children[i];
	}
	return node;
}

/** 依据 sizing 策略计算插入后同层各节点的新 size（就地修改传入数组元素） */
function applySizing(children: GridNode[], refIndex: number, newIndex: number, sizing: Sizing): void {
	if (sizing === 'distribute') {
		const each = 1 / children.length;
		for (const c of children) c.size = each;
		return;
	}
	// split/auto：新节点取参考节点一半
	const half = children[refIndex].size / 2;
	children[refIndex].size = half;
	children[newIndex].size = half;
}

/** 在 branch 的 refIndex 旁插入新叶（返回新 branch） */
function insertSibling(
	branch: GridBranch,
	refIndex: number,
	insertBefore: boolean,
	newLeaf: GridLeaf,
	sizing: Sizing
): GridBranch {
	const next = cloneBranch(branch);
	const insertAt = insertBefore ? refIndex : refIndex + 1;
	next.children.splice(insertAt, 0, newLeaf);
	// splice 后参考叶索引偏移：insertBefore 时新叶占据 refIndex，参考叶后移一位，
	// 仍用旧索引会把新叶（size 0）当参考叶求半，导致新组零尺寸溢出叠画
	const refIndexAfter = insertBefore ? refIndex + 1 : refIndex;
	applySizing(next.children, refIndexAfter, insertAt, sizing);
	return next;
}

/** 沿路径不可变更新：把 path 处节点替换为 updater 结果（path 为空=替换根） */
function replaceAtPath(
	root: GridBranch,
	path: number[],
	updater: (n: GridNode) => GridNode
): GridBranch {
	if (path.length === 0) {
		return updater(root) as GridBranch;
	}
	const next = cloneBranch(root);
	let node: GridBranch = next;
	for (let d = 0; d < path.length - 1; d++) {
		const child = node.children[path[d]];
		node = child as GridBranch;
	}
	node.children[path[path.length - 1]] = updater(node.children[path[path.length - 1]]);
	return next;
}

/** 根仅剩单分支子节点时提升该子节点为根（继承根份额，防份额语义悬空） */
function promoteSingleBranchRoot(branch: GridBranch): GridBranch {
	if (branch.children.length === 1 && branch.children[0].type === 'branch') {
		const only = branch.children[0];
		return { ...only, size: branch.size };
	}
	return branch;
}

/** 在参考视图旁按方向插入新视图；参考叶不存在时返回原树 */
export function addView(
	root: GridBranch,
	referenceId: string,
	direction: GroupDirection,
	newId: string,
	sizing: Sizing = 'auto'
): GridBranch {
	const path = findLeafPath(root, referenceId);
	if (!path) return root;

	const wantOrientation = orientationOfDirection(direction);
	const insertBefore = isNegativeDirection(direction);
	const newLeaf: GridLeaf = { type: 'leaf', id: newId, size: 0 };

	// 从叶的父层向根层找第一个方向匹配的分支（同向祖先直接插兄弟）
	for (let k = path.length - 1; k >= 0; k--) {
		const branchPath = path.slice(0, k);
		const branchNode = nodeAtPath(root, branchPath);
		if (branchNode.type === 'branch' && branchNode.orientation === wantOrientation) {
			const refIndex = path[k];
			return replaceAtPath(root, branchPath, (n) =>
				n.type === 'branch' ? insertSibling(n, refIndex, insertBefore, newLeaf, sizing) : n
			);
		}
	}

	// 无同向祖先：用同向 wrapper 包裹参考叶（替换参考叶自身位置）
	const wrapped = replaceAtPath(root, path, (n) => {
		if (n.type !== 'leaf') return n;
		// info 参考叶归一化为 1：子节点尺寸是 wrapper 内相对份额（须和为 1），
		// info 直接携带旧上下文份额会让 split 后同级 flex-grow 总和小于 1，分支填不满留白
		const normalized: GridLeaf = { ...n, size: 1 };
		const wrapper: GridBranch = {
			type: 'branch',
			orientation: wantOrientation,
			size: n.size,
			children: insertBefore ? [newLeaf, normalized] : [normalized, newLeaf],
		};
		applySizing(wrapper.children, insertBefore ? 1 : 0, insertBefore ? 0 : 1, sizing);
		return wrapper;
	});
	// 根仅剩单分支子节点时提升（单叶根正交拆分后根方向随 wrapper）
	return promoteSingleBranchRoot(wrapped);
}

/** 从树中移除叶；仅剩单子的分支被提升；最后一个叶被移除返回 null；未找到返回原树 */
export function removeView(root: GridBranch, id: string): GridBranch | null {
	const path = findLeafPath(root, id);
	if (!path) return root;

	const removeAt = (branch: GridBranch, remaining: number[]): GridBranch | GridLeaf | null => {
		const next = cloneBranch(branch);
		const [removed] = next.children.splice(remaining[0], 1);
		if (remaining.length === 1) {
			if (next.children.length === 0) return null;
			// 份额归还：均摊给余下节点
			const share = removed.size / next.children.length;
			for (const c of next.children) c.size += share;
			return collapseSingleBranch(next);
		}
		if (next.children.length === 0) return null;
		const sub = removeAt(removed as GridBranch, remaining.slice(1));
		if (sub === null) {
			if (next.children.length === 0) return null;
			const share = removed.size / next.children.length;
			for (const c of next.children) c.size += share;
			return collapseSingleBranch(next);
		}
		next.children.splice(remaining[0], 0, sub);
		return collapseSingleBranch(next);
	};

	const result = removeAt(root, path);
	if (result === null) return null;
	if (result.type === 'leaf') {
		// 根被提升为叶：包回单叶根
		return { type: 'branch', orientation: 'horizontal', size: 1, children: [result] };
	}
	return result;
}

/** 分支仅剩单子时塌缩为该子（继承分支槽位份额：子节点份额是分支内相对语义，塌缩后随槽位失效） */
function collapseSingleBranch(branch: GridBranch): GridBranch | GridLeaf {
	if (branch.children.length === 1) {
		const only = branch.children[0];
		return { ...only, size: branch.size };
	}
	return branch;
}

/** 移动视图到参考视图旁（remove + add 复合语义） */
export function moveView(
	root: GridBranch,
	id: string,
	referenceId: string,
	direction: GroupDirection
): GridBranch | null {
	const removed = removeView(root, id);
	if (!removed) return null;
	return addView(removed, referenceId, direction, id);
}

/**
 * 按方向枚举参考叶的全部邻居叶 id。
 * 语义：沿方向找到的第一个同向分支层起，收集参考叶该侧的全部兄弟叶（不含参考叶）。
 */
export function getNeighborViews(root: GridBranch, leafId: string, direction: GroupDirection): string[] {
	const path = findLeafPath(root, leafId);
	if (!path) return [];

	const wantOrientation = orientationOfDirection(direction);
	const wantNegative = isNegativeDirection(direction);

	// 从叶的父层向根层找第一个方向匹配的分支
	for (let k = path.length - 1; k >= 0; k--) {
		const branchPath = path.slice(0, k);
		const branchNode = nodeAtPath(root, branchPath);
		if (branchNode.type !== 'branch' || branchNode.orientation !== wantOrientation) {
			continue;
		}
		const refIndex = path[k];
		const out: string[] = [];
		const indices: number[] = [];
		if (wantNegative) {
			for (let i = refIndex - 1; i >= 0; i--) indices.push(i);
		} else {
			for (let i = refIndex + 1; i < branchNode.children.length; i++) indices.push(i);
		}
		for (const i of indices) {
			collectLeafIds(branchNode.children[i], out);
		}
		return out;
	}
	return [];
}

/** 递归收集叶 id（辅助） */
function collectLeafIds(node: GridNode, out: string[]): void {
	if (node.type === 'leaf') {
		out.push(node.id);
	} else {
		for (const c of node.children) collectLeafIds(c, out);
	}
}

/**
 * 调整 branch 内 index 与 index+1 的相对份额（deltaRatio 为本次增量占比）。
 * contentPx 为该分支内容区像素尺寸：提供时按 MIN_LEAF_SIZE_PX 换算最小份额钳制，
 * 缺省退化为极小保底（仅防负/归零）。
 */
export function resizeChildren(
	root: GridBranch,
	branchPath: number[],
	index: number,
	deltaRatio: number,
	contentPx?: number
): GridBranch {
	const next = cloneBranch(root);
	let node: GridBranch = next;
	for (const i of branchPath) {
		const c = node.children[i];
		if (c.type !== 'branch') return root;
		node = c;
	}
	const a = node.children[index];
	const b = node.children[index + 1];
	if (!a || !b) return root;
	const minShare = contentPx && contentPx > 0 ? MIN_LEAF_SIZE_PX / contentPx : 0.01;
	const delta = Math.max(-a.size + minShare, Math.min(b.size - minShare, deltaRatio));
	a.size += delta;
	b.size -= delta;
	return next;
}

/** 钳制拖拽 delta：任一侧叶低于最小像素尺寸对应份额时截断 */
export function clampResizeDelta(
	root: GridBranch,
	branchPath: number[],
	index: number,
	deltaRatio: number,
	branchContentPx: number
): number {
	let node: GridBranch = root;
	for (const i of branchPath) {
		const c = node.children[i];
		if (c.type !== 'branch') return deltaRatio;
		node = c;
	}
	const a = node.children[index];
	const b = node.children[index + 1];
	if (!a || !b) return deltaRatio;

	// 子树最小可行份额：叶=最小像素对应份额；分支=各子节点最小可行份额之和
	const minRatioOf = (n: GridNode): number => {
		if (n.type === 'leaf') return MIN_LEAF_SIZE_PX / Math.max(branchContentPx, 1);
		let sum = 0;
		for (const c of n.children) sum += minRatioOf(c);
		return sum;
	};
	const maxDelta = Math.max(0, a.size - minRatioOf(a));
	const minDelta = -Math.max(0, b.size - minRatioOf(b));
	return Math.min(maxDelta, Math.max(minDelta, deltaRatio));
}

/** 递归均分所有分支的 children 份额（子分支继承父均分值，叶取该层均分值） */
export function distributeAll(root: GridBranch): GridBranch {
	const walk = (branch: GridBranch, size: number): GridBranch => {
		const each = size / branch.children.length;
		return {
			...branch,
			size,
			children: branch.children.map((c) =>
				c.type === 'leaf' ? { ...c, size: each } : walk(c, each)
			),
		};
	};
	return walk(root, 1);
}
