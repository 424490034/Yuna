import { useEffect, useRef } from 'react';
import { useI18nOptional } from '../../../i18n/I18nContext';

/** 空组右键菜单动作（拆分方向四项 + 关闭组；语义见 delta spec 空组菜单） */
export type EmptyGroupContextAction = 'splitUp' | 'splitDown' | 'splitLeft' | 'splitRight' | 'closeGroup';

/** 空组右键菜单 props */
export type EmptyEditorGroupContextProps = {
	/** 屏幕坐标 */
	x: number;
	y: number;
	/** 动作回调 */
	onAction: (action: EmptyGroupContextAction) => void;
	/** 关闭菜单 */
	onClose: () => void;
};

/** 空组右键菜单（Empty Editor Group Context：拆分到方向 / 关闭组） */
export function EmptyEditorGroupContext({ x, y, onAction, onClose }: EmptyEditorGroupContextProps) {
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

	/** 菜单项（拆分方向 + 关闭组） */
	const items: Array<{ id: EmptyGroupContextAction; label: string }> = [
		{ id: 'splitLeft', label: label('editor.emptyGroupMenu.splitLeft', 'Split Left') },
		{ id: 'splitRight', label: label('editor.emptyGroupMenu.splitRight', 'Split Right') },
		{ id: 'splitUp', label: label('editor.emptyGroupMenu.splitUp', 'Split Up') },
		{ id: 'splitDown', label: label('editor.emptyGroupMenu.splitDown', 'Split Down') },
		{ id: 'closeGroup', label: label('editor.emptyGroupMenu.closeGroup', 'Close Group') },
	];

	return (
		<div ref={rootRef} className="ref-editor-tab-context" role="menu" style={{ top: y, left: x }} onKeyDown={onMenuKeyDown}>
			{items.map((item) => (
				<button
					key={item.id}
					type="button"
					role="menuitem"
					className="ref-editor-tab-context-item"
					onClick={() => {
						onClose();
						onAction(item.id);
					}}
				>
					{item.label}
				</button>
			))}
		</div>
	);
}
