import { useEffect, useRef } from 'react';
import { useI18nOptional } from '../../../../../../../agent-chat/src/i18n/I18nContext';
import { EXTERNAL_ROOT_KEY } from '../../../../../../../agent-chat/src/utils/workspaceFolders';
import type { EditorTab } from '../../../../../../../agent-chat/src/components/editor/EditorTabBar';

/** 标签右键菜单动作 */
export type EditorTabContextAction = {
	/** 动作 id（语义见 delta spec 标签右键菜单项） */
	id:
		| 'close'
		| 'closeOthers'
		| 'closeToTheRight'
		| 'closeSaved'
		| 'closeAll'
		| 'pin'
		| 'unpin'
		| 'splitRight'
		| 'splitDown'
		| 'splitLeft'
		| 'splitUp'
		| 'copyPath'
		| 'keepOpen'
		| 'addToChat'
		| 'addToNewChat'
		| 'reopenWith'
		| 'moveToNewWindow'
		| 'copyToNewWindow'
		| 'stick'
		| 'unstick'
		| 'closeSelected';
	/** 展示文案 */
	label: string;
	/** 是否禁用 */
	disabled?: boolean;
};

/** 标签右键菜单 props */
export type EditorTabContextMenuProps = {
	/** 屏幕坐标（contextmenu 事件位置） */
	x: number;
	y: number;
	/** 目标标签 */
	tab: EditorTab;
	/** 动作点击回调 */
	onAction: (id: EditorTabContextAction['id'], tab: EditorTab) => void;
	/** 关闭菜单回调 */
	onClose: () => void;
};

/** 标签右键菜单（portal 由调用方控制挂载容器；点击外部/Escape 关闭） */
export function EditorTabContextMenu({ x, y, tab, onAction, onClose }: EditorTabContextMenuProps) {
	// 菜单根引用（点击外部关闭判定）
	const rootRef = useRef<HTMLDivElement | null>(null);
	// i18n（Provider 外回退英文原文）
	const i18n = useI18nOptional();
	/** 菜单项文案（key 缺失时回退英文原文） */
	const label = (key: string, fallback: string): string => i18n?.t(key) ?? fallback;

	// 点击外部 / Escape 关闭
	useEffect(() => {
		const onMouseDown = (e: MouseEvent): void => {
			if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
				onClose();
			}
		};
		const onKeyDown = (e: KeyboardEvent): void => {
			if (e.key === 'Escape') {
				onClose();
			}
		};
		window.addEventListener('mousedown', onMouseDown, true);
		window.addEventListener('keydown', onKeyDown, true);
		return () => {
			window.removeEventListener('mousedown', onMouseDown, true);
			window.removeEventListener('keydown', onKeyDown, true);
		};
	}, [onClose]);

	/** 菜单项定义（分组次序：Close 系 → Reopen → Preview/Pin → Split → Window → Path → Chat） */
	const items: EditorTabContextAction[] = [
			{ id: 'close', label: label('editor.tabMenu.close', 'Close') },
			{ id: 'closeOthers', label: label('editor.tabMenu.closeOthers', 'Close Others') },
			{ id: 'closeToTheRight', label: label('editor.tabMenu.closeToTheRight', 'Close to the Right') },
			{ id: 'closeSaved', label: label('editor.tabMenu.closeSaved', 'Close Saved') },
			{ id: 'closeAll', label: label('editor.tabMenu.closeAll', 'Close All') },
			// Reopen Editor With…（编辑器类型切换菜单占位，接入解析器时填充子菜单）
			{ id: 'reopenWith', label: label('editor.tabMenu.reopenWith', 'Reopen Editor With...') },
			...(tab.pinned
				? [{ id: 'unpin' as const, label: label('editor.tabMenu.unpin', 'Unpin') }]
				: [{ id: 'pin' as const, label: label('editor.tabMenu.pin', 'Pin') }]),
			// 钉住区互斥项（stick 语义 = pin + 入钉住区；已 sticky 显示解除项）
			...(tab.sticky
				? [{ id: 'unstick' as const, label: label('editor.tabMenu.unstick', 'Unstick') }]
				: [{ id: 'stick' as const, label: label('editor.tabMenu.stick', 'Stick') }]),
			// 多选批量关闭（选中数 > 1 时展示，官方 Close Selected 语义）
			...(tab.selected ? [{ id: 'closeSelected' as const, label: label('editor.tabMenu.closeSelected', 'Close Selected') }] : []),
			{ id: 'splitRight', label: label('editor.tabMenu.splitRight', 'Split Right') },
			{ id: 'splitDown', label: label('editor.tabMenu.splitDown', 'Split Down') },
			{ id: 'splitLeft', label: label('editor.tabMenu.splitLeft', 'Split Left') },
			{ id: 'splitUp', label: label('editor.tabMenu.splitUp', 'Split Up') },
			// Move/Copy into New Window（窗口拖出菜单占位，接线归拖出窗口域）
			{ id: 'moveToNewWindow', label: label('editor.tabMenu.moveToNewWindow', 'Move into New Window') },
			{ id: 'copyToNewWindow', label: label('editor.tabMenu.copyToNewWindow', 'Copy into New Window') },
		{ id: 'copyPath', label: label('editor.tabMenu.copyPath', 'Copy Path') },
		...(tab.preview ? [{ id: 'keepOpen' as const, label: label('editor.tabMenu.keepOpen', 'Keep Open') }] : []),
		// info 资源管理器右键相同保留项置尾（外部/虚拟文档无归属根，不展示）
		...(tab.filePath && tab.rootKey !== EXTERNAL_ROOT_KEY && !tab.virtualContent
			? [
					{ id: 'addToChat' as const, label: label('explorer.ctx.addToChat', 'Add File to Yuna Chat') },
					{ id: 'addToNewChat' as const, label: label('explorer.ctx.addToNewChat', 'Add File to New Yuna Chat') },
				]
			: []),
	];

	return (
		<div ref={rootRef} className="ref-editor-tab-context" role="menu" style={{ top: y, left: x }}>
			{items.map((item) => (
				<button
					key={item.id}
					type="button"
					role="menuitem"
					className="ref-editor-tab-context-item"
					disabled={item.disabled}
					onClick={() => {
						onClose();
						onAction(item.id, tab);
					}}
				>
					{item.label}
				</button>
			))}
		</div>
	);
}
