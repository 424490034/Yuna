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

/** 尺寸浮点全等容差（份额归一后 1e-6 足够） */
const SIZE_EPSILON = 1e-6;

/** 同层节点尺寸是否全部相等（auto 策略的「已均分」检测） */
function areSizesEqual(children: GridNode[]): boolean {
	for (const c of children) {
		if (Math.abs(c.size - children[0].size) > SIZE_EPSILON) return false;
	}
	return true;
}

/** 依据 sizing 策略计算插入后同层各节点的新 size（就地修改传入数组元素） */
function applySizing(
	children: GridNode[],
	refIndex: number,
	newIndex: number,
	sizing: Sizing,
	wasUniform: boolean
): void {
	if (sizing === 'distribute') {
		const each = 1 / children.length;
		for (const c of children) c.size = each;
		return;
	}
	// info auto：插入前同层已均分则插入后保持全局均分（VS Code Sizing.Auto 语义），否则按 split 对半
	if (sizing === 'auto' && wasUniform) {
		const each = 1 / children.length;
		for (const c of children) c.size = each;
		return;
	}
	// split：新节点取参考节点一半（refIndex 必须指向插入后数组中参考节点的实际位置）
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
	// info 均分检测必须在插入前做（新叶 size 初值 0 会破坏全等判定）
	const wasUniform = areSizesEqual(branch.children);
	const next = cloneBranch(branch);
	const insertAt = insertBefore ? refIndex : refIndex + 1;
	next.children.splice(insertAt, 0, newLeaf);
	// info 负向插入后参考叶位于 insertAt+1，sizing 参考索引必须指向它（新叶 size 初值为 0，用旧 refIndex 会算出 0）
	const sizingRefIndex = insertBefore ? insertAt + 1 : refIndex;
	applySizing(next.children, sizingRefIndex, insertAt, sizing, wasUniform);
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

/** 根仅剩单分支子节点时提升该子节点为根 */
function promoteSingleBranchRoot(branch: GridBranch): GridBranch {
	if (branch.children.length === 1 && branch.children[0].type === 'branch') {
		return branch.children[0];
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
		const wrapper: GridBranch = {
			type: 'branch',
			orientation: wantOrientation,
			size: n.size,
			children: insertBefore ? [newLeaf, { ...n }] : [{ ...n }, newLeaf],
		};
		// info wrapper 两叶场景：auto/split 均为对半，wasUniform 语义等价传 false
		applySizing(wrapper.children, insertBefore ? 1 : 0, insertBefore ? 0 : 1, sizing, false);
		return wrapper;
	});
	// 根仅剩单分支子节点时提升（单叶根正交拆分后根方向随 wrapper）
	return promoteSingleBranchRoot(wrapped);
}

/** 从树中移除叶；仅剩单子的分支被提升；最后一个叶被移除返回 null；未找到返回原树。
 *  份额归还（auto 语义）：均分布局均摊；否则整块归前邻（删首组归后邻）。 */
export function removeView(root: GridBranch, id: string): GridBranch | null {
	const path = findLeafPath(root, id);
	if (!path) return root;

	const removeAt = (branch: GridBranch, remaining: number[]): GridBranch | GridLeaf | null => {
		const next = cloneBranch(branch);
		// info 归还策略在删除前判定（删除后数组已变）
		const wasUniform = areSizesEqual(next.children);
		const removedIndex = remaining[0];
		const [removed] = next.children.splice(removedIndex, 1);
		if (remaining.length === 1) {
			if (next.children.length === 0) return null;
			redistributeRemoval(next.children, removedIndex, removed.size, wasUniform);
			return collapseSingleBranch(next);
		}
		if (next.children.length === 0) return null;
		const sub = removeAt(removed as GridBranch, remaining.slice(1));
		if (sub === null) {
			if (next.children.length === 0) return null;
			redistributeRemoval(next.children, removedIndex, removed.size, wasUniform);
			return collapseSingleBranch(next);
		}
		next.children.splice(removedIndex, 0, sub);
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

/** 被删节点份额归还给兄弟：均分布局均摊；否则整块给前邻（删首组给后邻） */
function redistributeRemoval(children: GridNode[], removedIndex: number, removedSize: number, wasUniform: boolean): void {
	if (wasUniform) {
		const share = removedSize / children.length;
		for (const c of children) c.size += share;
		return;
	}
	const target = removedIndex > 0 ? children[removedIndex - 1] : children[0];
	if (target) {
		target.size += removedSize;
	}
}

/** 分支仅剩单子且该子为 branch 时提升子节点，否则原样返回 */
function collapseSingleBranch(branch: GridBranch): GridBranch | GridLeaf {
	if (branch.children.length === 1 && branch.children[0].type === 'branch') {
		return branch.children[0];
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

/** 调整 branch 内 index 与 index+1 的相对份额（deltaRatio 为容量占比变化；防负保底 1%） */
export function resizeChildren(
	root: GridBranch,
	branchPath: number[],
	index: number,
	deltaRatio: number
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
	const delta = Math.max(-a.size + 0.01, Math.min(b.size - 0.01, deltaRatio));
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
