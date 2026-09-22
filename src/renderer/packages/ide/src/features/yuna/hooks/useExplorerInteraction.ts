import { useCallback, useMemo, useState } from 'react';
import type { DirEntry, ExplorerClipboardState, ExplorerInlineEdit, WorkspaceExplorerActions } from '../components/sidebar/explorerTypes';

export type UseExplorerInteractionParams = {
	actions: WorkspaceExplorerActions | null;
	clipboard: ExplorerClipboardState;
	setClipboard: (c: ExplorerClipboardState) => void;
	rootKey?: string;
	/** 打开文件（Enter / 单击） */
	onOpenFile: (rel: string) => void;
	/** 目录展开/折叠（键盘 ←→ 与 inline 提交后联动） */
	toggleDir: (rel: string) => void;
	expandDir: (rel: string) => void;
	/** 目录当前是否展开（键盘 ← 语义分流用） */
	isExpanded: (rel: string) => boolean;
	/** 由 rel 找父目录 rel（根为空串） */
	parentRelOf: (rel: string) => string;
};

/** 待确认删除目标（rels 多选批量；单条时 isDir 供文案分流；permanent=true 走永久删除） */
export type DeleteConfirmState = { rels: string[]; isDir: boolean; permanent: boolean } | null;

/**
 * 资源管理器树交互状态机：多选（Ctrl/Shift）、roving 键盘导航、
 * 剪切/复制/粘贴、inline 新建/重命名、删除确认。
 * 与 VS Code Explorer 交互一致；树数据（expanded/cache）由组件本体持有，经回调联动。
 */
export function useExplorerInteraction(params: UseExplorerInteractionParams) {
	const { actions, clipboard, setClipboard, rootKey, onOpenFile, toggleDir, expandDir, isExpanded, parentRelOf } =
		params;
	// 多选集合（Ctrl/Shift 累积；空集合时以 focus 行为准）
	const [selectedRels, setSelectedRels] = useState<ReadonlySet<string>>(new Set());
	// 键盘焦点行（roving；null 表示树未获焦）
	const [focusRel, setFocusRel] = useState<string | null>(null);
	// Shift 范围选择锚点（最近一次单选行）
	const [anchorRel, setAnchorRel] = useState<string | null>(null);
	// inline 输入（新建文件/文件夹/重命名共用）
	const [inlineEdit, setInlineEdit] = useState<ExplorerInlineEdit>(null);
	// 删除确认弹窗目标
	const [deleteConfirm, setDeleteConfirm] = useState<DeleteConfirmState>(null);

	/** 本次操作目标集合：右键/快捷键命中的行在多选集合中时取全集合，否则取该行 */
	const targetRels = useCallback(
		(ent: DirEntry): string[] => {
			if (selectedRels.has(ent.rel) && selectedRels.size > 1) {
				return [...selectedRels];
			}
			return [ent.rel];
		},
		[selectedRels]
	);

	/** 单击选中：文件同步打开、目录切换展开（与现状单击即开一致） */
	const selectOnly = useCallback(
		(ent: DirEntry) => {
			setSelectedRels(new Set([ent.rel]));
			setAnchorRel(ent.rel);
			setFocusRel(ent.rel);
		},
		[]
	);

	/** 行点击处理：plain 单选打开 / Ctrl 切换多选 / Shift 范围多选（visibleRels 为 DFS 可见序） */
	const handleRowClick = useCallback(
		(ent: DirEntry, e: React.MouseEvent, visibleRels: readonly DirEntry[]) => {
			if (e.ctrlKey || e.metaKey) {
				setSelectedRels((prev) => {
					const next = new Set(prev);
					if (next.has(ent.rel)) {
						next.delete(ent.rel);
					} else {
						next.add(ent.rel);
					}
					return next;
				});
				setAnchorRel(ent.rel);
				setFocusRel(ent.rel);
				return;
			}
			if (e.shiftKey && anchorRel) {
				const from = visibleRels.findIndex((r) => r.rel === anchorRel);
				const to = visibleRels.findIndex((r) => r.rel === ent.rel);
				if (from >= 0 && to >= 0) {
					const [lo, hi] = from < to ? [from, to] : [to, from];
					setSelectedRels(new Set(visibleRels.slice(lo, hi + 1).map((r) => r.rel)));
					setFocusRel(ent.rel);
					return;
				}
			}
			selectOnly(ent);
			if (ent.isDirectory) {
				toggleDir(ent.rel);
			} else {
				onOpenFile(ent.rel);
			}
		},
		[anchorRel, selectOnly, toggleDir, onOpenFile]
	);

	/** 打开新建 inline 输入（标题栏/右键共用；parentRel 缺省为根） */
	const beginCreate = useCallback(
		(kind: 'file' | 'dir', parentRel = '') => {
			if (!actions) {
				return;
			}
			setInlineEdit({ kind: kind === 'file' ? 'new-file' : 'new-dir', parentRel });
			if (parentRel) {
				expandDir(parentRel);
			}
		},
		[actions, expandDir]
	);

	/** 打开重命名 inline 输入 */
	const beginRename = useCallback((ent: DirEntry) => {
		setInlineEdit({ kind: 'rename', rel: ent.rel, isDir: ent.isDirectory, initial: ent.name });
	}, []);

	/** inline 提交（Enter/失焦）：新建走 createEntry，重命名走 rename */
	const commitInlineEdit = useCallback(
		async (value: string) => {
			const edit = inlineEdit;
			setInlineEdit(null);
			if (!edit || !actions) {
				return;
			}
			const name = value.trim();
			if (edit.kind === 'rename') {
				if (name === '' || name === edit.initial) {
					return;
				}
				await actions.rename(edit.rel, edit.isDir, name);
				return;
			}
			if (name === '') {
				return;
			}
			const kind = edit.kind === 'new-file' ? 'file' : 'dir';
			const ok = await actions.createEntry(edit.parentRel, name, kind);
			if (ok) {
				setSelectedRels(new Set());
			}
		},
		[inlineEdit, actions]
	);

	/** 剪切当前目标（多选集合；isDir 从可见条目查） */
	const cutTarget = useCallback(
		(ent: DirEntry, visibleRels: readonly DirEntry[]) => {
			if (!actions) {
				return;
			}
			const rels = targetRels(ent);
			const dirMap = new Map(visibleRels.map((r) => [r.rel, r.isDirectory]));
			setClipboard({
				mode: 'cut',
				items: rels.map((rel) => ({ rel, isDir: dirMap.get(rel) ?? ent.isDirectory })),
				rootKey: rootKey ?? 'main',
			});
		},
		[actions, targetRels, setClipboard, rootKey]
	);

	/** 复制当前目标（多选集合；isDir 从可见条目查） */
	const copyTarget = useCallback(
		(ent: DirEntry, visibleRels: readonly DirEntry[]) => {
			if (!actions) {
				return;
			}
			const rels = targetRels(ent);
			const dirMap = new Map(visibleRels.map((r) => [r.rel, r.isDirectory]));
			setClipboard({
				mode: 'copy',
				items: rels.map((rel) => ({ rel, isDir: dirMap.get(rel) ?? false })),
				rootKey: rootKey ?? 'main',
			});
		},
		[actions, targetRels, setClipboard, rootKey]
	);

	/** 粘贴到目标目录（跨根剪贴板禁用由菜单层判断；提交后清空剪切态） */
	const pasteInto = useCallback(
		async (destDirRel: string) => {
			if (!actions || !clipboard || clipboard.rootKey !== (rootKey ?? 'main')) {
				return;
			}
			const ok = await actions.pasteEntries(destDirRel, clipboard.mode, clipboard.items, {});
			if (ok && clipboard.mode === 'cut') {
				setClipboard(null);
			}
		},
		[actions, clipboard, rootKey, setClipboard]
	);

	/** 删除当前目标（回收站） */
	const trashTarget = useCallback(
		(ent: DirEntry) => {
			if (!actions) {
				return;
			}
			setDeleteConfirm({ rels: targetRels(ent), isDir: ent.isDirectory, permanent: false });
		},
		[actions, targetRels]
	);

	/** 永久删除当前目标 */
	const deletePermanentTarget = useCallback(
		(ent: DirEntry) => {
			if (!actions) {
				return;
			}
			setDeleteConfirm({ rels: targetRels(ent), isDir: ent.isDirectory, permanent: true });
		},
		[actions, targetRels]
	);

	/** 键盘导航（容器 onKeyDown；visibleRels 为 DFS 可见序，entryByRel 供查询条目） */
	const handleKeyDown = useCallback(
		(
			e: React.KeyboardEvent,
			visibleRels: readonly DirEntry[]
		) => {
			if (!actions || inlineEdit) {
				return;
			}
			const idx = focusRel ? visibleRels.findIndex((r) => r.rel === focusRel) : -1;
			const entryAt = (i: number): DirEntry | null => visibleRels[i] ?? null;
			const moveFocus = (next: number) => {
				const ent = entryAt(Math.max(0, Math.min(visibleRels.length - 1, next)));
				if (ent) {
					setFocusRel(ent.rel);
					setSelectedRels(new Set([ent.rel]));
					setAnchorRel(ent.rel);
				}
				e.preventDefault();
			};
			if (e.key === 'ArrowDown') {
				moveFocus(idx + 1);
				return;
			}
			if (e.key === 'ArrowUp') {
				moveFocus(idx - 1);
				return;
			}
			if (e.key === 'ArrowRight' || e.key === 'ArrowLeft' || e.key === 'Enter') {
				const ent = entryAt(idx);
				if (!ent) {
					return;
				}
				if (ent.isDirectory) {
					if (e.key === 'ArrowLeft') {
						// info 已展开目录折叠；未展开目录回跳父目录
						if (isExpanded(ent.rel)) {
							toggleDir(ent.rel);
						} else {
							const parent = parentRelOf(ent.rel);
							if (parent !== ent.rel) {
								setFocusRel(parent);
								setSelectedRels(new Set([parent]));
								setAnchorRel(parent);
							}
						}
					} else if (e.key === 'ArrowRight') {
						expandDir(ent.rel);
					} else {
						toggleDir(ent.rel);
					}
				} else if (e.key === 'Enter') {
					onOpenFile(ent.rel);
				}
				e.preventDefault();
				return;
			}
			if (e.key === 'F2') {
				const ent = entryAt(idx);
				if (ent) {
					beginRename(ent);
					e.preventDefault();
				}
				return;
			}
			if (e.key === 'Delete') {
				const ent = entryAt(idx);
				if (ent) {
					if (e.shiftKey) {
						deletePermanentTarget(ent);
					} else {
						trashTarget(ent);
					}
					e.preventDefault();
				}
				return;
			}
			if ((e.ctrlKey || e.metaKey) && (e.key === 'x' || e.key === 'c' || e.key === 'v')) {
				const ent = entryAt(idx);
				if (!ent) {
					return;
				}
				if (e.key === 'v') {
					const dir = ent.isDirectory ? ent.rel : parentRelOf(ent.rel);
					void pasteInto(dir);
				} else if (e.key === 'x') {
					cutTarget(ent, visibleRels);
				} else {
					copyTarget(ent, visibleRels);
				}
				e.preventDefault();
				return;
			}
			if (e.key === 'Escape') {
				if (clipboard?.mode === 'cut') {
					setClipboard(null);
				}
				setSelectedRels(new Set());
				e.preventDefault();
			}
		},
		[
			actions,
			inlineEdit,
			focusRel,
			onOpenFile,
			toggleDir,
			expandDir,
			isExpanded,
			parentRelOf,
			beginRename,
			deletePermanentTarget,
			trashTarget,
			pasteInto,
			cutTarget,
			copyTarget,
			clipboard,
			setClipboard,
		]
	);

	/** 确认删除（弹窗确定按钮） */
	const confirmDelete = useCallback(async () => {
		const target = deleteConfirm;
		if (!target || !actions) {
			return false;
		}
		const ok = target.permanent
			? await actions.deletePermanentEntries(target.rels)
			: await actions.trashEntries(target.rels);
		if (ok) {
			setDeleteConfirm(null);
		}
		return ok;
	}, [deleteConfirm, actions]);

	/** 取消删除确认弹窗 */
	const cancelDelete = useCallback(() => setDeleteConfirm(null), []);

	/** 右键行时同步选中态：未在多选集合中的行单选该行（与 VS Code 一致） */
	const syncContextMenuSelection = useCallback(
		(ent: DirEntry) => {
			if (!selectedRels.has(ent.rel)) {
				selectOnly(ent);
			}
		},
		[selectedRels, selectOnly]
	);

	return useMemo(
		() => ({
			selectedRels,
			focusRel,
			inlineEdit,
			deleteConfirm,
			setInlineEdit,
			handleRowClick,
			handleKeyDown,
			beginCreate,
			beginRename,
			commitInlineEdit,
			cutTarget,
			copyTarget,
			pasteInto,
			trashTarget,
			deletePermanentTarget,
			confirmDelete,
			cancelDelete,
			syncContextMenuSelection,
			targetRels,
			setSelectedRels,
		}),
		[
			selectedRels,
			focusRel,
			inlineEdit,
			deleteConfirm,
			handleRowClick,
			handleKeyDown,
			beginCreate,
			beginRename,
			commitInlineEdit,
			cutTarget,
			copyTarget,
			pasteInto,
			trashTarget,
			deletePermanentTarget,
			confirmDelete,
			cancelDelete,
			syncContextMenuSelection,
			targetRels,
		]
	);
}
