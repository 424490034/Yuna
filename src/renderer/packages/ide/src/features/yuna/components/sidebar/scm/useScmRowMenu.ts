/**
 * SCM 行右键菜单状态：锚点、菜单项与行内动作入口。
 */

import { useCallback, useMemo, useState, type MouseEvent as ReactMouseEvent } from 'react';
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
export function useScmRowMenu(t: TFunction, handlers: ScmRepoRowHandlers): ScmRowMenu {
	// 菜单锚点
	const [rowMenu, setRowMenu] = useState<ScmRowMenuState | null>(null);

	/** 打开菜单并阻止默认右键行为 */
	const openRowMenu = useCallback((resource: ScmResource, event: ReactMouseEvent) => {
		event.preventDefault();
		event.stopPropagation();
		setRowMenu({ x: event.clientX, y: event.clientY, rel: resource.rel, state: resource.state });
	}, []);
	/** 关闭菜单 */
	const closeRowMenu = useCallback(() => setRowMenu(null), []);

	/** 按分区裁剪菜单项 */
	const rowMenuItems = useMemo((): ScmMenuItem[] => {
		if (!rowMenu) {
			return [];
		}
		const stageable = rowMenu.state === 'workingTree' || rowMenu.state === 'untracked';
		return buildScmRowMenuItems({
			t,
			state: rowMenu.state,
			onOpenFile: () => handlers.onOpenFile(rowMenu.rel),
			onOpenChange: () => handlers.onOpenChange(rowMenu.rel),
			onCopyPath: () => handlers.onCopyPath(rowMenu.rel),
			onReveal: () => handlers.onReveal(rowMenu.rel),
			onStage: stageable ? () => handlers.onStage(rowMenu.rel) : undefined,
			onUnstage: rowMenu.state === 'index' ? () => handlers.onUnstage(rowMenu.rel) : undefined,
			onDiscard: stageable ? () => handlers.onDiscard(rowMenu.rel) : undefined,
			onOpenMergeEditor: rowMenu.state === 'merge' ? () => handlers.onOpenMergeEditor(rowMenu.rel) : undefined,
		});
	}, [rowMenu, t, handlers]);

	return { rowMenu, rowMenuItems, openRowMenu, closeRowMenu };
}
