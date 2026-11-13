/**
 * 主项目分支列表状态：展开、重命名、新建、右键菜单与检出。
 */

import { useCallback, useMemo, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { useI18n } from '../../../i18n';
import type { ScmWriteActions } from '../../../hooks/useScmWriteActions';
import type { ScmMenuItem } from '../ScmContextMenu';
import type { ScmBranchRenaming } from './ScmBranchList';

/** 分支列表锚点 */
export interface ScmBranchMenuAnchor {
	/** 视口横坐标 */
	x: number;
	/** 视口纵坐标 */
	y: number;
	/** 目标分支 */
	name: string;
}

/** 主项目分支列表入参 */
export interface ScmMainBranchListParams {
	/** 当前分支 */
	current: string;
	/** 检出分支 */
	onCheckout(name: string): void;
	/** 写操作集合 */
	actions: ScmWriteActions;
}

/** 主项目分支列表结果 */
export interface ScmMainBranchListState {
	/** 是否展开 */
	open: boolean;
	/** 切换展开 */
	toggle(): void;
	/** 关闭列表 */
	close(): void;
	/** 重命名内联态 */
	renaming: ScmBranchRenaming | null;
	/** 新建分支草稿 */
	newDraft: string;
	/** 右键菜单锚点 */
	menu: ScmBranchMenuAnchor | null;
	/** 右键菜单项 */
	menuItems: ScmMenuItem[];
	/** 检出分支（收起列表） */
	select(name: string): void;
	/** 打开分支右键菜单 */
	openMenu(name: string, event: ReactMouseEvent): void;
	/** 关闭分支右键菜单 */
	closeMenu(): void;
	/** 更新重命名草稿 */
	changeRename(draft: string): void;
	/** 提交重命名 */
	submitRename(): void;
	/** 取消重命名 */
	cancelRename(): void;
	/** 更新新建分支草稿 */
	changeNewDraft(value: string): void;
	/** 提交新建分支 */
	submitNewBranch(): void;
}

/** 主项目分支列表 hook */
export function useScmMainBranchList(params: ScmMainBranchListParams): ScmMainBranchListState {
	const { t } = useI18n();
	const { current, onCheckout, actions } = params;
	// 展开态
	const [open, setOpen] = useState(false);
	// 重命名内联态
	const [renaming, setRenaming] = useState<ScmBranchRenaming | null>(null);
	// 新建分支草稿
	const [newDraft, setNewDraft] = useState('');
	// 分支右键菜单锚点
	const [menu, setMenu] = useState<ScmBranchMenuAnchor | null>(null);

	/** 切换展开 */
	const toggle = useCallback(() => setOpen((prev) => !prev), []);
	/** 关闭列表 */
	const close = useCallback(() => setOpen(false), []);

	/** 检出分支并收起列表 */
	const select = useCallback(
		(name: string) => {
			setOpen(false);
			if (name !== current) {
				onCheckout(name);
			}
		},
		[current, onCheckout]
	);

	/** 打开分支右键菜单 */
	const openMenu = useCallback((name: string, event: ReactMouseEvent) => {
		setMenu({ x: event.clientX, y: event.clientY, name });
	}, []);
	/** 关闭分支右键菜单 */
	const closeMenu = useCallback(() => setMenu(null), []);

	/** 更新重命名草稿 */
	const changeRename = useCallback((draft: string) => {
		setRenaming((prev) => (prev ? { old: prev.old, draft } : prev));
	}, []);
	/** 取消重命名 */
	const cancelRename = useCallback(() => setRenaming(null), []);

	/** 提交重命名 */
	const submitRename = useCallback(async () => {
		if (!renaming) {
			return;
		}
		const name = renaming.draft.trim();
		if (!name || name === renaming.old) {
			setRenaming(null);
			return;
		}
		const ok = await actions.renameBranch(renaming.old, name);
		if (ok) {
			setRenaming(null);
		}
	}, [renaming, actions]);

	/** 更新新建分支草稿 */
	const changeNewDraft = useCallback((value: string) => setNewDraft(value), []);

	/** 提交新建分支 */
	const submitNewBranch = useCallback(async () => {
		const name = newDraft.trim();
		if (!name) {
			return;
		}
		const ok = await actions.createBranch(name);
		if (ok) {
			setNewDraft('');
			setOpen(false);
		}
	}, [newDraft, actions]);

	/** 分支右键菜单项 */
	const menuItems = useMemo(
		(): ScmMenuItem[] => [
			{ key: 'checkout', label: t('scm.checkout'), onClick: () => onCheckout(menu?.name ?? '') },
			...(menu && menu.name !== current
				? [
						{ key: 'rename', label: t('scm.renameBranch'), onClick: () => setRenaming({ old: menu.name, draft: menu.name }) },
						{ key: 'delete', label: t('scm.deleteBranch'), danger: true, onClick: () => actions.requestDeleteBranch(menu.name, false) },
					]
				: []),
		],
		[t, menu, current, onCheckout, actions]
	);

	return {
		open,
		toggle,
		close,
		renaming,
		newDraft,
		menu,
		menuItems,
		select,
		openMenu,
		closeMenu,
		changeRename,
		submitRename,
		cancelRename,
		changeNewDraft,
		submitNewBranch,
	};
}
