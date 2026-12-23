import { useEffect, useRef } from 'react';
import { useI18nOptional } from '../../../../../../../agent-chat/src/i18n/I18nContext';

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

	/** 菜单项（拆分方向 + 关闭组） */
	const items: Array<{ id: EmptyGroupContextAction; label: string }> = [
		{ id: 'splitLeft', label: label('editor.emptyGroupMenu.splitLeft', 'Split Left') },
		{ id: 'splitRight', label: label('editor.emptyGroupMenu.splitRight', 'Split Right') },
		{ id: 'splitUp', label: label('editor.emptyGroupMenu.splitUp', 'Split Up') },
		{ id: 'splitDown', label: label('editor.emptyGroupMenu.splitDown', 'Split Down') },
		{ id: 'closeGroup', label: label('editor.emptyGroupMenu.closeGroup', 'Close Group') },
	];

	return (
		<div ref={rootRef} className="ref-editor-tab-context" role="menu" style={{ top: y, left: x }}>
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
