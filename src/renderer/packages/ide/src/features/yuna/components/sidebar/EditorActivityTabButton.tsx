/**
 * EditorActivityTabButton — 活动栏单视图按钮：图标 + 数字角标 + 拖拽 + 右键。
 *
 * 角标视觉：官方 badge-content 语义（右下圆形 16px、字号 9px/600、胶囊圆角）；
 * 拖拽：HTML5 DnD（dragover 落点前后判定，drop 通知父级重排）。
 */

import { useCallback, useState } from 'react';
import { aggregateActivityBadge } from '../../utils/activityBadge';
import type { ActivityBadge } from '../../utils/activityBadge';
import type { SidebarViewId } from './editorLeftSidebarOrder';

/** 按钮 props */
export interface EditorActivityTabButtonProps {
	/** 视图 id */
	view: SidebarViewId;
	/** 标题/aria 文案 */
	title: string;
	/** 是否激活 */
	isActive: boolean;
	/** 图标节点 */
	icon: React.ReactNode;
	/** 角标数值来源（null = 数据不可达降级隐藏） */
	badge: ActivityBadge | null;
	/** 点击（父级已带防抖与 toggle 语义） */
	onActivate: () => void;
	/** 拖拽放置到本视图（before/after 落点） */
	onDropTo: (source: SidebarViewId, target: SidebarViewId) => void;
	/** 右键菜单（视口坐标 + 视图 id） */
	onContextMenu: (x: number, y: number, view: SidebarViewId) => void;
}

/** 编辑器活动栏单视图按钮 */
export function EditorActivityTabButton({
	view,
	title,
	isActive,
	icon,
	badge,
	onActivate,
	onDropTo,
	onContextMenu,
}: EditorActivityTabButtonProps) {
	// 拖拽落点方位（before/after，用于插入竖线视觉）
	const [dropSide, setDropSide] = useState<'before' | 'after' | null>(null);

	// dragover：按光标在按钮上半/下半判定落点前后
	const handleDragOver = useCallback((e: React.DragEvent) => {
		const rect = e.currentTarget.getBoundingClientRect();
		const before = e.clientY - rect.top < rect.height / 2;
		setDropSide(before ? 'before' : 'after');
		e.preventDefault();
	}, []);

	// dragleave：离开按钮即清除落点
	const handleDragLeave = useCallback(() => {
		setDropSide(null);
	}, []);

	// drop：读取拖拽数据中的源视图并通知父级重排
	const handleDrop = useCallback(
		(e: React.DragEvent) => {
			e.preventDefault();
			const source = e.dataTransfer.getData('application/x-yuna-sidebar-view') as SidebarViewId;
			setDropSide(null);
			if (source && source !== view) {
				onDropTo(source, view);
			}
		},
		[view, onDropTo]
	);

	// 拖拽开始：写入源视图 id（自定义 MIME）
	const handleDragStart = useCallback(
		(e: React.DragEvent) => {
			e.dataTransfer.setData('application/x-yuna-sidebar-view', view);
			e.dataTransfer.effectAllowed = 'move';
		},
		[view]
	);

	// 右键：阻止默认菜单并上抛坐标
	const handleContextMenu = useCallback(
		(e: React.MouseEvent) => {
			e.preventDefault();
			e.stopPropagation();
			onContextMenu(e.clientX, e.clientY, view);
		},
		[view, onContextMenu]
	);

	return (
		<button
			type="button"
			className={`ref-editor-sidebar-tab ${isActive ? 'is-active' : ''} ${
				dropSide ? `is-drop-${dropSide}` : ''
			}`}
			title={title}
			aria-label={title}
			aria-pressed={isActive}
			draggable
			onDragStart={handleDragStart}
			onDragOver={handleDragOver}
			onDragLeave={handleDragLeave}
			onDrop={handleDrop}
			onContextMenu={handleContextMenu}
			onClick={onActivate}
		>
			{icon}
			{badge && badge.count > 0 ? (
				<span className="ref-editor-sidebar-badge" aria-label={`${title} ${badge.count}`}>
					{badge.count > 999 ? '999+' : String(badge.count)}
				</span>
			) : null}
		</button>
	);
}

/** 由三源聚合角标（薄封装便于测试注入） */
export function aggregateSidebarBadge(sources: {
	scmChanges: number;
	errorCount: number;
	extensionUpdates: number;
}): ActivityBadge | null {
	return aggregateActivityBadge(sources);
}
