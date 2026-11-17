/**
 * EditorSidebarContextMenu — 活动栏右键菜单（复用 SCM 轻量菜单样式）。
 *
 * 官方菜单语义：隐藏该视图（pinned count>1 门禁）/ 重置排序 / 全部显示。
 */

import { ScmContextMenu } from './ScmContextMenu';
import type { ScmMenuItem } from './ScmContextMenu';
import type { SidebarViewId } from './editorLeftSidebarOrder';
import type { TFunction } from '../../i18n';

/** 菜单 props */
export interface EditorSidebarContextMenuProps {
	/** 视口 x 坐标 */
	x: number;
	/** 视口 y 坐标 */
	y: number;
	/** 右键命中的视图 id */
	view: SidebarViewId;
	/** 当前隐藏集合 */
	hidden: readonly SidebarViewId[];
	/** 翻译函数 */
	t: TFunction;
	/** 视图展示名映射 */
	viewNameOf: (view: SidebarViewId) => string;
	/** 关闭菜单 */
	onClose: () => void;
	/** 切换隐藏指定视图 */
	onToggleHidden: (view: SidebarViewId) => void;
	/** 重置排序与隐藏 */
	onReset: () => void;
	/** 移动到辅助侧栏（无对应辅助容器时不提供） */
	onMoveToAuxBar?: () => void;
}

/** 活动栏右键菜单（构建官方三项：隐藏/重置/全部显示） */
export function EditorSidebarContextMenu({
	x,
	y,
	view,
	hidden,
	t,
	viewNameOf,
	onClose,
	onToggleHidden,
	onReset,
	onMoveToAuxBar,
}: EditorSidebarContextMenuProps) {
	// 可见视图数（隐藏门禁：至少保留一个）
	const visibleCount = 5 - hidden.length;
	// 隐藏项文案与门禁（官方 Hide 'xxx'）
	const items: ScmMenuItem[] = [
		{
			key: 'hide',
			label: t('sidebar.hideView', { name: viewNameOf(view) }),
			disabled: !hidden.includes(view) && visibleCount <= 1,
			onClick: () => onToggleHidden(view),
			separatorBefore: true,
		},
		{
			key: 'reset',
			label: t('sidebar.resetOrder'),
			onClick: onReset,
		},
		{
			key: 'showAll',
			label: t('sidebar.showAllViews'),
			disabled: hidden.length === 0,
			onClick: onReset,
		},
	];
	// 移动到辅助侧栏（仅在该视图存在对应辅助容器时展示，官方 Move To 语义）
	if (onMoveToAuxBar) {
		items.push({
			key: 'moveToAuxBar',
			label: t('sidebar.moveToAuxBar'),
			onClick: onMoveToAuxBar,
			separatorBefore: true,
		});
	}
	return <ScmContextMenu x={x} y={y} items={items} onClose={onClose} />;
}
