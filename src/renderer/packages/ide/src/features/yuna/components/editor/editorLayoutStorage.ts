/**
 * editorLayoutStorage：编辑器分组布局的窗口本地持久化（localStorage）。
 * 恢复失败 / 版本不符 → 返回 null，调用方回落单组（不得让编辑器区不可用）。
 */

import { readLocal, writeLocal } from '../../../../../../agent-chat/src/utils/localStore';
import {
	parseWindowScopedEnvelope,
	readLatestWindowScopedEntry,
	readWindowScopedEntry,
	readWindowStorageId,
	writeWindowScopedEntry,
} from '../../utils/windowScopedStorage';
import { deserializeGrid, type ISerializedGrid } from './grid/gridSerialization';
import type {
	SavedEditorGroup,
	SavedEditorLayout,
	SavedEditorLayoutV1,
} from './editorLayoutStorageV2';
import { migrateLayoutV1ToV2, sanitizeGroupExtendedFields } from './editorLayoutStorageV2';

/** v2 类型与迁移/净化转发导出（既有 import 路径兼容） */
export type { SavedEditorGroup, SavedEditorLayout, SavedEditorLayoutV1 } from './editorLayoutStorageV2';
export { migrateLayoutV1ToV2 } from './editorLayoutStorageV2';

/** 持久化键前缀（窗口本地态，不进主进程；实际键按工作区根拼接隔离） */
export const EDITOR_LAYOUT_KEY = 'yuna:editor-layout-v1';

/** 净化用最小树节点（与序列化结构同构，叶/分支皆可为根） */
type SanitizeLeaf = { type: 'leaf'; id: string; size: number };
type SanitizeBranch = { type: 'branch'; orientation: 'horizontal' | 'vertical'; size: number; children: SanitizeNode[] };
type SanitizeNode = SanitizeLeaf | SanitizeBranch;

/** 收集网格树中全部叶 id（按顺序） */
function collectLeafIds(node: SanitizeNode, out: string[]): void {
	if (node.type === 'leaf') {
		out.push(node.id);
		return;
	}
	for (const c of node.children) {
		collectLeafIds(c, out);
	}
}

/** 移除指定叶 id 的节点；若父分支只剩单子则用该子替换父分支（路径压缩），根可塌缩为叶 */
function removeLeaf(node: SanitizeBranch, leafId: string): SanitizeNode {
	const kept: SanitizeNode[] = [];
	for (const c of node.children) {
		if (c.type === 'leaf' && c.id === leafId) continue;
		kept.push(c.type === 'branch' ? removeLeaf(c, leafId) : c);
	}
	if (kept.length === 0) {
		return { type: 'branch', orientation: node.orientation, size: node.size, children: [] };
	}
	if (kept.length === 1) {
		kept[0].size = node.size;
		return kept[0];
	}
	return { type: 'branch', orientation: node.orientation, size: node.size, children: kept };
}

/** 统计叶数量 */
function countLeaves(node: SanitizeNode): number {
	if (node.type === 'leaf') return 1;
	return node.children.reduce((acc, c) => acc + countLeaves(c), 0);
}

/**
 * 布局净化：修复历史 id 冲突等脏数据，保证 grid 叶与组数据一致后返回。
 * 合法布局中叶 id 唯一且每个叶都有组数据（保存时 grid 与 groups 原子同写），
 * 故叶 id 重复（全部剔除）与无组数据的孤儿叶均视为脏数据从网格剔除；
 * 剔除后无剩余叶或组数据为空 → 返回 null（调用方回落单组）。
 * 组条目形状泛型：v1（id/tabIds/activeTabId/mru）与 v2（含扩展字段）同走本净化。
 */
export function sanitizeSavedLayout<T extends { id: string; tabIds: string[] }>(
	grid: ISerializedGrid,
	groups: T[],
	activeGroupId: string
): { grid: ISerializedGrid; groups: T[]; activeGroupId: string } | null {
	if (groups.length === 0) {
		return null;
	}
	const groupIds = new Set(groups.map((g) => g.id));
	// 判定各叶去留：叶 id 重复（含首次出现）与孤儿叶均剔除——按 id 剔除无法区分
	// 重复叶位置，而重复本身就是脏数据，全剔后由剩余合法叶重建网格
	const leafIds: string[] = [];
	collectLeafIds(grid.root, leafIds);
	const counts = new Map<string, number>();
	for (const id of leafIds) {
		counts.set(id, (counts.get(id) ?? 0) + 1);
	}
	const dropIds = new Set<string>();
	let keptCount = 0;
	for (const id of leafIds) {
		if ((counts.get(id) ?? 0) > 1 || !groupIds.has(id)) {
			dropIds.add(id);
			continue;
		}
		keptCount++;
	}
	if (keptCount === 0) {
		return null;
	}
	if (dropIds.size > 0) {
		// 结构化克隆后按 id 逐个剔除；根塌缩为叶时包回 branch 保持网格根约束
		const tree = JSON.parse(JSON.stringify(grid.root)) as SanitizeBranch;
		let current: SanitizeNode = tree;
		for (const id of dropIds) {
			// 保底：剔除过程不允许清空网格（keptCount>0 保证至少一个保留叶存在）
			if (countLeaves(current) <= 1) break;
			if (current.type === 'leaf') break;
			current = removeLeaf(current, id);
		}
		if (countLeaves(current) === 0) {
			return null;
		}
		const finalRoot: SanitizeBranch =
			current.type === 'leaf'
				? { type: 'branch', orientation: tree.orientation, size: 1, children: [current] }
				: current;
		// 净化后的树重走反序列化校验
		const revalidated = deserializeGrid({ orientation: grid.orientation, root: finalRoot });
		if (!revalidated) return null;
		grid.root = JSON.parse(JSON.stringify(finalRoot)) as ISerializedGrid['root'];
	}
	// 活动组指向被剔除的叶时回退首个保留叶
	if (dropIds.has(activeGroupId) || !groupIds.has(activeGroupId)) {
		const firstKept = leafIds.find((id) => !dropIds.has(id));
		if (!firstKept) return null;
		activeGroupId = firstKept;
	}
	return { grid, groups, activeGroupId };
}

/**
 * 恢复快照幽灵 tabId 剪除：过滤无法补建实体的引用（git 虚拟文档仅内存、不可解析 id 等），
 * 并丢弃因此变空的组（与保存侧空组过滤同语义，防幽灵引用令组永久判非空、空白组无法自动回收）。
 * 活动 tab 失效时回退组内最后一个存活 tab，mru 同步过滤；全部组被剪空返回空数组（调用方回落全新单组）。
 * 组条目泛型透传：v2 扩展字段（preview/pinned/sticky/locked）原样保留，不因剪除降级丢失。
 */
export function pruneSnapshotGhostTabs<T extends { id: string; tabIds: string[]; activeTabId: string | null; mru: string[] }>(
	groups: T[],
	isAliveTabId: (tabId: string) => boolean
): T[] {
	const pruned: T[] = [];

	// info 逐组过滤成员：无存活成员的组不保留（空组不进恢复态）
	for (const g of groups) {
		const tabIds = g.tabIds.filter((tid) => isAliveTabId(tid));
		if (tabIds.length === 0) {
			continue;
		}
		// info 活动 tab 不在存活集合时回退组内最后一个存活 tab（防活动 tab 悬空渲染空壳）
		const activeTabId = g.activeTabId != null && tabIds.includes(g.activeTabId)
			? g.activeTabId
			: tabIds[tabIds.length - 1];
		pruned.push({
			...g,
			id: g.id,
			tabIds,
			activeTabId,
			mru: g.mru.filter((tid) => tabIds.includes(tid)),
		});
	}

	return pruned;
}

/** 规范化工作区根（反斜杠转正斜杠 + 去尾分隔符 + 转小写），空值返回空串 */
function normalizeWorkspaceRootKey(workspaceRoot: string | null | undefined): string {
	return (workspaceRoot ?? '').trim().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}

/**
 * 按工作区根派生布局存储键：每个项目各自持久化编辑器布局（标签与内容分离，重启后自动恢复）。
 * 无工作区（欢迎页/宿主空窗口）返回 null，调用方跳过持久化。
 */
export function editorLayoutStorageKeyFor(workspaceRoot: string | null | undefined): string | null {
	const key = normalizeWorkspaceRootKey(workspaceRoot);
	return key ? `${EDITOR_LAYOUT_KEY}:${key}` : null;
}

/**
 * 保存布局：按窗口 id 分桶合并写入（保留其他窗口条目），避免同根多窗互相覆盖。
 * v1/v2 均可入盘（迁移发生在恢复侧，盘上数据形态与写入时一致）。
 * @param windowId 可选的窗口 id（缺省读取 URL query yunaWinId）
 */
export function saveEditorLayout(
	storageKey: string,
	state: SavedEditorLayout | SavedEditorLayoutV1,
	windowId: string = readWindowStorageId(),
): void {
	try {
		const raw = readLocal(storageKey);
		writeLocal(
			storageKey,
			writeWindowScopedEntry({
				raw: typeof raw === 'string' ? raw : undefined,
				winId: windowId,
				value: state,
			}),
		);
	} catch {
		/* 序列化失败静默忽略（布局持久化为尽力而为） */
	}
}

/**
 * v2 布局净化入口：网格叶净化（复用 v1 净化规则）+ 组扩展字段净化。
 * v1 legacy 组条目（无扩展字段）同走本入口：扩展字段按缺失处理（undefined → 过滤后为空集合）。
 */
export function sanitizeSavedLayoutV2<T extends { id: string; tabIds: string[] }>(
	grid: ISerializedGrid,
	groups: T[],
	activeGroupId: string
): { grid: ISerializedGrid; groups: SavedEditorGroup[]; activeGroupId: string } | null {
	const base = sanitizeSavedLayout(grid, groups, activeGroupId);
	if (!base) return null;
	return {
		grid: base.grid,
		groups: sanitizeGroupExtendedFields(base.groups),
		activeGroupId: base.activeGroupId,
	};
}

/** 校验/迁移/净化布局载荷；无数据或结构非法返回 null */
function sanitizeLayoutPayload(parsed: unknown): SavedEditorLayout | null {
	// info 版本迁移先于结构校验：v1 快照补扩展字段后与 v2 同链路校验
	const migrated = migrateLayoutV1ToV2(parsed as SavedEditorLayoutV1 | SavedEditorLayout | null);
	if (!migrated) return null;
	if (typeof migrated.activeGroupId !== 'string' || migrated.activeGroupId.length === 0) return null;
	if (!Array.isArray(migrated.groups)) return null;
	const grid = deserializeGrid(migrated.grid);
	if (!grid) return null;
	const groups = migrated.groups.filter(
		(g): g is SavedEditorGroup =>
			typeof g?.id === 'string' &&
			Array.isArray(g?.tabIds) &&
			g.tabIds.every((t) => typeof t === 'string')
	);
	// 净化历史脏数据（叶 id 重复/孤儿叶/悬空引用）：不可恢复时返回 null 回落单组
	const sanitized = sanitizeSavedLayoutV2(migrated.grid as ISerializedGrid, groups, migrated.activeGroupId);
	if (!sanitized) return null;
	return {
		version: 2,
		grid: sanitized.grid,
		groups: sanitized.groups,
		activeGroupId: sanitized.activeGroupId,
	};
}

/** 从原始存储串解析窗口布局：窗口级信封优先，旧版平铺载荷回退 */
function readLayoutPayload(
	raw: string | null | undefined,
	windowId: string,
): { payload: unknown; mtime: number } | null {
	if (typeof raw !== 'string' || raw.trim() === '') {
		return null;
	}
	const envelope = parseWindowScopedEnvelope<SavedEditorLayoutV1 | SavedEditorLayout>(raw);
	if (envelope) {
		const own = readWindowScopedEntry(envelope, windowId);
		if (own) {
			return { payload: own.value, mtime: own.mtime };
		}
		const latest = readLatestWindowScopedEntry(envelope);
		if (latest) {
			return { payload: latest.value, mtime: latest.mtime };
		}
		return null;
	}
	// info 旧版平铺布局：保留兼容读取（后续写入自动升级为窗口级信封）
	return { payload: JSON.parse(raw) as unknown, mtime: 0 };
}

/**
 * 读取布局（当前窗口条目优先，无条目回落最近写入窗口；旧版平铺载荷兼容）。
 * 无数据/结构非法/解析失败返回 null；v1 数据迁移到 v2 后返回。
 */
export function loadEditorLayout(
	storageKey: string,
	windowId: string = readWindowStorageId(),
): SavedEditorLayout | null {
	try {
		const selected = readLayoutPayload(readLocal(storageKey), windowId);
		if (!selected) return null;
		return sanitizeLayoutPayload(selected.payload);
	} catch {
		// 损坏数据：清空并回落单组
		try {
			writeLocal(storageKey, '');
		} catch {
			/* ignore */
		}
		return null;
	}
}

/**
 * 聚焦对账增量读取：仅当窗口条目 mtime 大于上次读取值才返回布局。
 * 旧版平铺载荷无 mtime，返回 null（调用方按全量恢复处理）。
 */
export function loadEditorLayoutIfNewer(args: {
	storageKey: string;
	lastMtime: number;
	windowId?: string;
}): { layout: SavedEditorLayout; mtime: number } | null {
	try {
		const envelope = parseWindowScopedEnvelope<SavedEditorLayoutV1 | SavedEditorLayout>(
			readLocal(args.storageKey),
		);
		if (!envelope) {
			return null;
		}
		const windowId = args.windowId ?? readWindowStorageId();
		const entry = readWindowScopedEntry(envelope, windowId) ?? readLatestWindowScopedEntry(envelope);
		if (!entry || entry.mtime <= args.lastMtime) {
			return null;
		}
		const layout = sanitizeLayoutPayload(entry.value);
		return layout ? { layout, mtime: entry.mtime } : null;
	} catch {
		return null;
	}
}
