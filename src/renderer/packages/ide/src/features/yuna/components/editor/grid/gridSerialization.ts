/**
 * Grid 序列化：视图树 ↔ 纯 JSON 结构的往返转换。
 * 实现 delta spec 的序列化/恢复语义（ISerializedGrid 往返与失败回落，见 specs/ide-editor-groups/spec.md）。
 */

import type { GridBranch, GridNode, GridOrientation } from '../../../../../../../agent-chat/src/components/editor/grid/gridModel';

/** 序列化叶节点 */
export interface ISerializedLeafNode {
	type: 'leaf';
	id: string;
	size: number;
}

/** 序列化分支节点 */
export interface ISerializedBranchNode {
	type: 'branch';
	orientation: GridOrientation;
	size: number;
	children: ISerializedNode[];
}

export type ISerializedNode = ISerializedLeafNode | ISerializedBranchNode;

/** 序列化网格（根 + 根方向） */
export interface ISerializedGrid {
	orientation: GridOrientation;
	root: ISerializedNode;
}

/** 序列化网格树为纯 JSON 结构 */
export function serializeGrid(root: GridBranch): ISerializedGrid {
	return {
		orientation: root.orientation,
		root: serializeNode(root),
	};
}

/** 递归序列化节点 */
function serializeNode(node: GridNode): ISerializedNode {
	if (node.type === 'leaf') {
		return { type: 'leaf', id: node.id, size: node.size };
	}
	return {
		type: 'branch',
		orientation: node.orientation,
		size: node.size,
		children: node.children.map(serializeNode),
	};
}

/** 判断未知值是否为普通对象 */
function isPlainObject(v: unknown): v is Record<string, unknown> {
	return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** 校验并转换叶节点；不合法返回 null */
function parseLeaf(raw: Record<string, unknown>): ISerializedLeafNode | null {
	if (raw.type !== 'leaf') return null;
	if (typeof raw.id !== 'string' || raw.id.length === 0) return null;
	if (typeof raw.size !== 'number' || !Number.isFinite(raw.size) || raw.size <= 0) return null;
	return { type: 'leaf', id: raw.id, size: raw.size };
}

/** 校验并转换分支节点（递归子节点）；不合法返回 null */
function parseBranch(raw: Record<string, unknown>): ISerializedBranchNode | null {
	if (raw.type !== 'branch') return null;
	if (raw.orientation !== 'horizontal' && raw.orientation !== 'vertical') return null;
	if (typeof raw.size !== 'number' || !Number.isFinite(raw.size) || raw.size <= 0) return null;
	if (!Array.isArray(raw.children) || raw.children.length === 0) return null;
	const children: ISerializedNode[] = [];
	for (const c of raw.children) {
		const parsed = parseNode(c);
		if (!parsed) return null;
		children.push(parsed);
	}
	return {
		type: 'branch',
		orientation: raw.orientation,
		size: raw.size,
		children,
	};
}

/** 校验并转换节点；不合法返回 null */
function parseNode(raw: unknown): ISerializedNode | null {
	if (!isPlainObject(raw)) return null;
	return parseLeaf(raw) ?? parseBranch(raw);
}

/**
 * 反序列化 JSON 为网格树；结构/字段校验失败返回 null。
 * 调用方对 null 必须回落为单组（不得让编辑器区不可用）。
 */
export function deserializeGrid(raw: unknown): GridBranch | null {
	if (!isPlainObject(raw)) return null;
	if (raw.orientation !== 'horizontal' && raw.orientation !== 'vertical') return null;
	const root = parseNode(raw.root);
	if (!root || root.type !== 'branch') return null;
	return normalizeSizes(root);
}

/** 递归归一化各分支子节点份额和为 1（治愈历史持久化数据中的坏份额，flex-grow 总和不足会留白） */
function normalizeSizes(node: GridBranch): GridBranch;
function normalizeSizes(node: GridNode): GridNode;
function normalizeSizes(node: GridNode): GridNode {
	if (node.type === 'leaf') return node;
	const children = node.children.map(normalizeSizes);
	const sum = children.reduce((acc, c) => acc + c.size, 0);
	if (sum > 0 && Math.abs(sum - 1) > 1e-9) {
		for (const c of children) {
			c.size = c.size / sum;
		}
	}
	return { ...node, children };
}
