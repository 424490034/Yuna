/**
 * SCM 行右键菜单状态：锚点、菜单项与行内动作入口。
 */

import { useCallback, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import type { TFunction } from '../../../i18n';
import type { ScmMenuItem } from '../ScmContextMenu';
import type { ScmResource, ScmResourceState } from './types';
import { buildScmRowMenuItems } from './scmGroupActions';
import type { ScmRepoRowHandlers } from './scmGroupTypes';

/** 行右键菜单锚点 */
export interface ScmRowMenuState {
	/** 视口横坐标 */
	x: number;
	/** 视口纵坐标 */
	y: number;
	/** 目标路径 */
	rel: string;
	/** 目标分区 */
	state: ScmResourceState;
}

/** 行菜单回调（新增能力保持可选，调用方未提供时不渲染对应项） */
export interface ScmRowMenuHandlers extends ScmRepoRowHandlers {
	/** 打开文件（HEAD） */
	onOpenFileHead?(rel: string): void;
	/** 与工作区比较 */
	onCompareWithWorkspace?(rel: string): void;
	/** 添加到 .gitignore（仅未跟踪分区渲染；rels 为目标路径集合） */
	onAddToGitignore?(rels: readonly string[]): void;
	/** 查看文件历史 */
	onOpenFileHistory?(rel: string): void;
}

/** 行右键菜单 hook 可选上下文 */
export interface ScmRowMenuOptions {
	/** 打开菜单时解析分区选中集合（多选右键用；缺省恒单行） */
	resolveSelection?(): readonly string[];
}

/** 行右键菜单结果 */
export interface ScmRowMenu {
	/** 当前锚点 */
	rowMenu: ScmRowMenuState | null;
	/** 菜单项 */
	rowMenuItems: ScmMenuItem[];
	/** 打开菜单 */
	openRowMenu(resource: ScmResource, event: ReactMouseEvent): void;
	/** 关闭菜单 */
	closeRowMenu(): void;
}

/** 行右键菜单 hook */
export function useScmRowMenu(t: TFunction, handlers: ScmRowMenuHandlers, options?: ScmRowMenuOptions): ScmRowMenu {
	// 菜单锚点
	const [rowMenu, setRowMenu] = useState<ScmRowMenuState | null>(null);
	// 打开菜单瞬间的分区选中集合快照（多选「添加到 .gitignore」用）
	const selectionRef = useRef<readonly string[]>([]);
	const resolveSelection = options?.resolveSelection;

	/** 打开菜单并阻止默认右键行为 */
	const openRowMenu = useCallback(
		(resource: ScmResource, event: ReactMouseEvent) => {
			event.preventDefault();
			event.stopPropagation();
			selectionRef.current = resolveSelection ? resolveSelection() : [];
			setRowMenu({ x: event.clientX, y: event.clientY, rel: resource.rel, state: resource.state });
		},
		[resolveSelection]
	);
	/** 关闭菜单 */
	const closeRowMenu = useCallback(() => setRowMenu(null), []);

	/** 按分区裁剪菜单项 */
	const rowMenuItems = useMemo((): ScmMenuItem[] => {
		if (!rowMenu) {
			return [];
		}
		const stageable = rowMenu.state === 'workingTree' || rowMenu.state === 'untracked';
		const onOpenFileHead = handlers.onOpenFileHead;
		const onCompareWithWorkspace = handlers.onCompareWithWorkspace;
		const onAddToGitignore = handlers.onAddToGitignore;
		const onOpenFileHistory = handlers.onOpenFileHistory;
		return buildScmRowMenuItems({
			t,
			state: rowMenu.state,
			onOpenFile: () => handlers.onOpenFile(rowMenu.rel),
			onOpenChange: () => handlers.onOpenChange(rowMenu.rel),
			onOpenFileHistory: onOpenFileHistory ? () => onOpenFileHistory(rowMenu.rel) : undefined,
			onOpenFileHead: onOpenFileHead ? () => onOpenFileHead(rowMenu.rel) : undefined,
			onCompareWithWorkspace: onCompareWithWorkspace ? () => onCompareWithWorkspace(rowMenu.rel) : undefined,
			onCopyPath: () => handlers.onCopyPath(rowMenu.rel),
			onReveal: () => handlers.onReveal(rowMenu.rel),
			onRevealInExplorer: handlers.onRevealInExplorer ? () => handlers.onRevealInExplorer?.(rowMenu.rel) : undefined,
			onStage: stageable ? () => handlers.onStage(rowMenu.rel) : undefined,
			onUnstage: rowMenu.state === 'index' ? () => handlers.onUnstage(rowMenu.rel) : undefined,
			onDiscard: stageable ? () => handlers.onDiscard(rowMenu.rel) : undefined,
			// info 仅未跟踪分区挂载；未携带选中集合时回退目标行自身
			onAddToGitignore:
				rowMenu.state === 'untracked' && onAddToGitignore
					? (rels) => onAddToGitignore(rels.length > 0 ? rels : [rowMenu.rel])
					: undefined,
			selectedRels: selectionRef.current,
			onOpenMergeEditor: rowMenu.state === 'merge' ? () => handlers.onOpenMergeEditor(rowMenu.rel) : undefined,
		});
	}, [rowMenu, t, handlers]);

	return { rowMenu, rowMenuItems, openRowMenu, closeRowMenu };
}
