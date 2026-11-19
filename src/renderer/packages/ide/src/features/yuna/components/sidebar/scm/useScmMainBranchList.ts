/**
 * 主项目分支列表状态：展开、重命名、新建、右键菜单与检出。
 */

import { useCallback, useMemo, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { useI18n } from '../../../i18n';
import type { ScmWriteActions } from '../../../hooks/useScmWriteActions';
import type { ScmMenuItem } from '../ScmContextMenu';
import type { ScmBranchRenamingState } from './ScmBranchQuickPick';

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
	renaming: ScmBranchRenamingState | null;
	/** 新建分支草稿 */
	newDraft: string;
	/** 新建分支输入聚焦信号（0 = 不聚焦） */
	newFocusToken: number;
	/** 展开列表并请求聚焦新建分支输入 */
	requestNewFocus(): void;
	/** 清除新建分支聚焦信号 */
	consumeNewFocus(): void;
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
	const [renaming, setRenaming] = useState<ScmBranchRenamingState | null>(null);
	// 新建分支草稿
	const [newDraft, setNewDraft] = useState('');
	// 新建分支输入聚焦信号
	const [newFocusToken, setNewFocusToken] = useState(0);
	// 分支右键菜单锚点
	const [menu, setMenu] = useState<ScmBranchMenuAnchor | null>(null);

	/** 切换展开 */
	const toggle = useCallback(() => setOpen((prev) => !prev), []);
	/** 关闭列表 */
	const close = useCallback(() => setOpen(false), []);

	/** 展开列表并请求聚焦新建分支输入（不会因已展开而收起） */
	const requestNewFocus = useCallback(() => {
		setOpen(true);
		setNewFocusToken((prev) => prev + 1);
	}, []);
	/** 清除新建分支聚焦信号 */
	const consumeNewFocus = useCallback(() => setNewFocusToken(0), []);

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

	/** 分支右键菜单项：当前分支仅重命名与删除，非当前分支按检出、合并、变基、重命名、删除 */
	const menuItems = useMemo((): ScmMenuItem[] => {
		if (!menu) {
			return [];
		}
		const target = menu.name;
		// 当前分支不可检出、合并或变基到自身，保留重命名并禁用删除
		if (target === current) {
			return [
				{ key: 'rename', label: t('scm.renameBranch'), onClick: () => setRenaming({ old: target, draft: target }) },
				{ key: 'delete', label: t('scm.deleteBranch'), danger: true, disabled: true },
			];
		}
		return [
			{ key: 'checkout', label: t('scm.checkout'), onClick: () => onCheckout(target) },
			{ key: 'merge', label: t('scm.action.mergeBranch'), onClick: () => void actions.mergeBranch(target) },
			{ key: 'rebase', label: t('scm.action.rebaseBranch'), onClick: () => void actions.rebaseBranch(target) },
			{ key: 'rename', label: t('scm.renameBranch'), onClick: () => setRenaming({ old: target, draft: target }) },
			{ key: 'delete', label: t('scm.deleteBranch'), danger: true, onClick: () => actions.requestDeleteBranch(target, false) },
		];
	}, [t, menu, current, onCheckout, actions]);

	return {
		open,
		toggle,
		close,
		renaming,
		newDraft,
		newFocusToken,
		requestNewFocus,
		consumeNewFocus,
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
