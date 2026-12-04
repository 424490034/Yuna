import { useEffect, useLayoutEffect, useRef } from 'react';
import { formatKeySequenceHint } from '../../../utils/keyHint';
import { readHotkeyPlatform } from '../../terminalWindow/terminalHotkeyPlatform';

/** 「更多」菜单项：分隔线 */
export type EditorTitleMenuSeparator = { kind: 'separator' };

/** 「更多」菜单项：动作项（勾选态/禁用态/键位标注） */
export type EditorTitleMenuItem = {
	kind: 'item';
	/** 动作 id（由 glue 分发） */
	id: string;
	/** 展示文案 */
	label: string;
	/** 勾选态（左侧 ✓） */
	checked?: boolean;
	/** 是否禁用 */
	disabled?: boolean;
	/** 右侧键位标注（如 Ctrl+K W） */
	keybinding?: string;
	/** 悬停提示（完整路径等） */
	title?: string;
};

/** 「更多」菜单条目（分隔线或动作项） */
export type EditorTitleMenuEntry = EditorTitleMenuSeparator | EditorTitleMenuItem;

/** 「更多」菜单 props（固定定位弹出，点击外部/Escape 关闭） */
export type EditorTitleMenuProps = {
	/** 弹出锚点（屏幕坐标，按钮左下角） */
	x: number;
	y: number;
	/** 菜单条目序列 */
	entries: EditorTitleMenuEntry[];
	/** 动作点击回调 */
	onAction: (id: string) => void;
	/** 关闭回调 */
	onClose: () => void;
};

/** 编辑器标题「更多」菜单（VSCode EditorTitle secondary 动作组） */
export function EditorTitleMenu({ x, y, entries, onAction, onClose }: EditorTitleMenuProps) {
	// 菜单根引用（点击外部关闭与视口内收敛定位）
	const rootRef = useRef<HTMLDivElement | null>(null);

	// 当前平台（用于把键位标注格式化为平台键帽）
	const platform = readHotkeyPlatform();

	// 渲染后收敛位置：不超出视口下/右缘
	useLayoutEffect(() => {
		const el = rootRef.current;
		if (!el) return;
		const rect = el.getBoundingClientRect();
		const clampedY = Math.max(8, Math.min(y, window.innerHeight - rect.height - 8));
		const clampedX = Math.max(8, Math.min(x, window.innerWidth - rect.width - 8));
		el.style.left = `${clampedX}px`;
		el.style.top = `${clampedY}px`;
	}, [x, y]);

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

	return (
		<div ref={rootRef} className="ref-editor-title-menu" role="menu" style={{ left: x, top: y }}>
			{entries.map((entry, idx) =>
				entry.kind === 'separator' ? (
					<div key={`sep:${idx}`} className="ref-editor-title-menu-sep" role="separator" />
				) : (
					<button
						key={entry.id}
						type="button"
						role="menuitemcheckbox"
						aria-checked={entry.checked === true}
						className="ref-editor-title-menu-item"
						disabled={entry.disabled}
						title={entry.title}
						onClick={() => {
							onClose();
							onAction(entry.id);
						}}
					>
						<span className="ref-editor-title-menu-check" aria-hidden>
							{entry.checked ? '✓' : ''}
						</span>
						<span className="ref-editor-title-menu-label">{entry.label}</span>
						{entry.keybinding ? (
							<span className="ref-editor-title-menu-kbd">
								{formatKeySequenceHint(entry.keybinding, platform)}
							</span>
						) : null}
					</button>
				)
			)}
		</div>
	);
}
