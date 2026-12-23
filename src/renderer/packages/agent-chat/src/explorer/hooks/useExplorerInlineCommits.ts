/**
 * useExplorerInlineCommits — 内联新建/重命名提交桥：
 * 提交动作、成功后定位选中，并接线内联编辑状态机。
 */

import { useCallback } from 'react';
import type { ExplorerModel } from '../explorerModel';
import { buildExpandedKey, flattenRows } from '../flattenRows';
import { useExplorerInlineEdit, type UseExplorerInlineEditResult } from '../useExplorerInlineEdit';
import type { ExplorerSelectionState } from '../behaviorTable';
import type { ExplorerInlineEdit } from '../types';
import type { TreeRestoreLoadStatus } from '../useTreeStateRestore';
import { parentRelOf } from '../pathUtils';
import type { UseExplorerModelParams } from './useExplorerModelTypes';

/** 默认提交回调（未注入动作桥时拒绝提交） */
async function rejectCommit(): Promise<boolean> {
	return false;
}

/** 默认重命名提交回调（未注入动作桥时拒绝提交） */
async function rejectCommitRename(): Promise<boolean> {
	return false;
}

/** hook 参数 */
export type UseExplorerInlineCommitsParams = {
	/** 多根模型引用 */
	modelRef: { current: ExplorerModel | null };
	/** 最新参数快照（提交回调） */
	paramsRef: { current: UseExplorerModelParams };
	/** 展开集合镜像 */
	expandedRef: { current: ReadonlySet<string> };
	/** 展开集合统一写入口 */
	applyExpanded: (updater: (prev: ReadonlySet<string>) => ReadonlySet<string>) => void;
	/** 确保目录已加载 */
	ensureDirLoaded: (rootKey: string, rel: string) => Promise<void>;
	/** 拉取目录并合入模型 */
	fetchDir: (rootKey: string, rel: string) => Promise<TreeRestoreLoadStatus>;
	/** 写入选择状态 */
	setSelection: (s: ExplorerSelectionState) => void;
};

/**
 * 内联编辑提交桥 hook。
 * @param p 模型引用/参数快照/展开集合/加载与选中回调
 * @returns 内联编辑状态机
 */
export function useExplorerInlineCommits(p: UseExplorerInlineCommitsParams): UseExplorerInlineEditResult {
	const { modelRef, paramsRef, expandedRef, applyExpanded, ensureDirLoaded, fetchDir, setSelection } = p;

	/** 同级既有名集合解析（B5.5 冲突校验：新建取目标父目录子名，重命名取其父目录子名；均按条目所属根） */
	const getSiblingNames = useCallback(
		(e: Exclude<ExplorerInlineEdit, null>): ReadonlySet<string> => {
			// 重命名取条目自身父目录，新建取目标父目录（rootKey 由编辑态携带，多根树按根查模型）
			const parentRel = e.kind === 'rename' ? parentRelOf(e.rel) : e.parentRel;
			const parent = modelRef.current?.getNode(e.rootKey, parentRel);
			return new Set((parent?.children ?? []).map((c) => c.name));
		},
		[modelRef],
	);

	/** 新建提交桥：成功后展开并加载父目录、选中新条目（新建语义；rootKey=目标根） */
	const handleCommitNew = useCallback(
		async (rootKey: string, parentRel: string, name: string, kind: 'file' | 'dir'): Promise<boolean> => {
			const ok = await (paramsRef.current.onCommitNew ?? rejectCommit)(rootKey, parentRel, name, kind);
			if (!ok) {
				return false;
			}
			if (parentRel) {
				/** 父目录展开键 */
				const parentKey = buildExpandedKey(rootKey, parentRel);
				applyExpanded((prev) => {
					if (prev.has(parentKey)) {
						return prev;
					}
					const next = new Set(prev);
					next.add(parentKey);
					return next;
				});
				await ensureDirLoaded(rootKey, parentRel);
			}
			// 新建后选中并 reveal 新条目（name 可能含多级路径）
			const newRel = parentRel ? `${parentRel}/${name}` : name;
			const model = modelRef.current;
			if (model) {
				const nextRows = flattenRows(model, { expanded: expandedRef.current, order: 'default' });
				// info 按归属根限定匹配：多根树同名 rel 时只选本次新建根下的条目
				const hit = nextRows.find(
					(r) => r.node.rootKey === rootKey && (r.node.rel === newRel || r.trail.some((n) => n.rel === newRel)),
				);
				if (hit) {
					setSelection({ focusKey: hit.key, selected: new Set([hit.key]), anchorKey: hit.key });
				}
			}
			return true;
		},
		[applyExpanded, ensureDirLoaded, expandedRef, modelRef, paramsRef, setSelection],
	);

	/** 重命名提交桥：成功后立即重拉所在目录并选中新名（不等文件监听/git 快照：改名后树即时反映新名） */
	const handleCommitRename = useCallback(
		async (rootKey: string, rel: string, isDir: boolean, nextName: string): Promise<boolean> => {
			const ok = await (paramsRef.current.onCommitRename ?? rejectCommitRename)(rootKey, rel, isDir, nextName);
			if (!ok) {
				return false;
			}
			// 父目录 rel（根级条目为 ''）
			const parentRel = parentRelOf(rel);
			await fetchDir(rootKey, parentRel);
			// 选中新名条目（改名后条目保持选中）
			const newRel = parentRel ? `${parentRel}/${nextName}` : nextName;
			const model = modelRef.current;
			if (model) {
				const nextRows = flattenRows(model, { expanded: expandedRef.current, order: 'default' });
				const hit = nextRows.find(
					(r) => r.node.rootKey === rootKey && (r.node.rel === newRel || r.trail.some((n) => n.rel === newRel)),
				);
				if (hit) {
					setSelection({ focusKey: hit.key, selected: new Set([hit.key]), anchorKey: hit.key });
				}
			}
			return true;
		},
		[expandedRef, fetchDir, modelRef, paramsRef, setSelection],
	);

	/** 内联编辑状态机（新建/重命名共用；提交按编辑态所属根分派） */
	return useExplorerInlineEdit({
		onCommitNew: handleCommitNew,
		onCommitRename: handleCommitRename,
		getSiblingNames,
	});
}
