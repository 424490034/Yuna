import { useEffect, useRef } from 'react';
import { useI18nOptional } from '../../../i18n/I18nContext';
import type { EditorTab } from '../EditorTabBar';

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
		| 'keepOpen';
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

	// 点击外部 / Escape 关闭；打开时聚焦首项（ARIA menu 契约）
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
		const raf = requestAnimationFrame(() => {
			rootRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
		});
		return () => {
			window.removeEventListener('mousedown', onMouseDown, true);
			window.removeEventListener('keydown', onKeyDown, true);
			cancelAnimationFrame(raf);
		};
	}, [onClose]);

	/** 菜单项间焦点循环（ArrowDown/Up 循环、Home/End 跳首尾） */
	const onMenuKeyDown = (e: React.KeyboardEvent): void => {
		if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return;
		e.preventDefault();
		const buttons = Array.from(rootRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []);
		if (buttons.length === 0) return;
		const cur = buttons.indexOf(document.activeElement as HTMLButtonElement);
		const next =
			e.key === 'Home'
				? 0
				: e.key === 'End'
					? buttons.length - 1
					: (cur + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
		buttons[next]?.focus();
	};

	/** 菜单项定义（按 delta spec 顺序；Pin/KeepOpen 随 tab 状态互斥） */
	const items: EditorTabContextAction[] = [
		{ id: 'close', label: label('editor.tabMenu.close', 'Close') },
		{ id: 'closeOthers', label: label('editor.tabMenu.closeOthers', 'Close Others') },
		{ id: 'closeToTheRight', label: label('editor.tabMenu.closeToTheRight', 'Close to the Right') },
		{ id: 'closeSaved', label: label('editor.tabMenu.closeSaved', 'Close Saved') },
		{ id: 'closeAll', label: label('editor.tabMenu.closeAll', 'Close All') },
		...(tab.pinned
			? [{ id: 'unpin' as const, label: label('editor.tabMenu.unpin', 'Unpin') }]
			: [{ id: 'pin' as const, label: label('editor.tabMenu.pin', 'Pin') }]),
		{ id: 'splitRight', label: label('editor.tabMenu.splitRight', 'Split Right') },
		{ id: 'splitDown', label: label('editor.tabMenu.splitDown', 'Split Down') },
		{ id: 'splitLeft', label: label('editor.tabMenu.splitLeft', 'Split Left') },
		{ id: 'splitUp', label: label('editor.tabMenu.splitUp', 'Split Up') },
		{ id: 'copyPath', label: label('editor.tabMenu.copyPath', 'Copy Path') },
		...(tab.preview ? [{ id: 'keepOpen' as const, label: label('editor.tabMenu.keepOpen', 'Keep Open') }] : []),
	];

	return (
		<div ref={rootRef} className="ref-editor-tab-context" role="menu" style={{ top: y, left: x }} onKeyDown={onMenuKeyDown}>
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
