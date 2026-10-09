import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import type { TFunction } from '../../i18n';

// 终端内右键菜单：纯展示，样式复用现有 ref-uterm-dropdown 系列类
type PtyTerminalContextMenuProps = {
	t: TFunction;
	menu: { x: number; y: number };
	hasSelection: boolean;
	/** 是否展示「添加到对话」项（未接线该能力时隐藏） */
	showAddToChat: boolean;
	/** 是否展示「添加整条命令到对话」项（存在已完成命令时展示） */
	hasLatestCommand: boolean;
	onCopy(): void;
	onPaste(): void;
	onSelectAll(): void;
	onAddToChat(): void;
	/** 添加整条命令（最新一条已完成命令的全量输出）到对话 */
	onAddCommandToChat(): void;
	onClose(): void;
};

export function PtyTerminalContextMenu({
	t,
	menu,
	hasSelection,
	showAddToChat,
	hasLatestCommand,
	onCopy,
	onPaste,
	onSelectAll,
	onAddToChat,
	onAddCommandToChat,
	onClose,
}: PtyTerminalContextMenuProps) {
	// 菜单节点引用：用于读取真实尺寸做视口钳制
	const menuRef = useRef<HTMLDivElement | null>(null);
	// 菜单落点：初始为点击坐标，挂载后按实测尺寸修正
	const [position, setPosition] = useState<{ left: number; top: number }>(() => ({
		left: menu.x,
		top: menu.y,
	}));

	// 布局阶段按真实尺寸钳制到视口内：无需硬编码估算，长文案/缩放字号也不溢出；
	// useLayoutEffect 在浏览器绘制前执行，因此不会出现先错位后跳动的闪烁
	useLayoutEffect(() => {
		const el = menuRef.current;
		if (!el || typeof window === 'undefined') {
			return;
		}
		const padding = 8;
		const rect = el.getBoundingClientRect();
		setPosition({
			left: Math.max(padding, Math.min(menu.x, window.innerWidth - rect.width - padding)),
			top: Math.max(padding, Math.min(menu.y, window.innerHeight - rect.height - padding)),
		});
	}, [menu]);

	// 内联定位样式：right 置 auto，避免与实测 left 冲突
	const style: CSSProperties = { left: position.left, top: position.top, right: 'auto' };

	// 关闭监听：点击菜单外部、Escape、窗口失焦或尺寸变化均关闭菜单
	useEffect(() => {
		const onPointerDown = (event: MouseEvent) => {
			const target = event.target as HTMLElement | null;
			if (target?.closest('.ref-uterm-context-menu')) {
				return;
			}
			onClose();
		};
		const onEscape = (event: KeyboardEvent) => {
			if (event.key === 'Escape') {
				onClose();
			}
		};
		document.addEventListener('mousedown', onPointerDown);
		document.addEventListener('keydown', onEscape);
		window.addEventListener('blur', onClose);
		window.addEventListener('resize', onClose);
		return () => {
			document.removeEventListener('mousedown', onPointerDown);
			document.removeEventListener('keydown', onEscape);
			window.removeEventListener('blur', onClose);
			window.removeEventListener('resize', onClose);
		};
	}, [onClose]);

	return (
		<div ref={menuRef} className="ref-uterm-dropdown ref-uterm-context-menu" role="menu" style={style}>
			<button
				type="button"
				role="menuitem"
				className="ref-uterm-dropdown-item"
				disabled={!hasSelection}
				onClick={onCopy}
			>
				{t('app.edit.copy')}
			</button>
			{/* 选区「添加到对话」：与右下角浮层同一动作，无选区时禁用 */}
			{showAddToChat ? (
				<button
					type="button"
					role="menuitem"
					className="ref-uterm-dropdown-item"
					disabled={!hasSelection}
					onClick={onAddToChat}
				>
					{t('app.addTerminalSelectionToChat')}
				</button>
			) : null}
			{/* 命令级「添加整条命令到对话」：整条命令的完整输出（含退出码），存在已完成命令时展示 */}
			{showAddToChat && hasLatestCommand ? (
				<button
					type="button"
					role="menuitem"
					className="ref-uterm-dropdown-item"
					onClick={onAddCommandToChat}
				>
					{t('app.addTerminalCommandToChat')}
				</button>
			) : null}
			<button
				type="button"
				role="menuitem"
				className="ref-uterm-dropdown-item"
				onClick={onPaste}
			>
				{t('app.edit.paste')}
			</button>
			<div className="ref-uterm-dropdown-sep" role="separator" />
			<button
				type="button"
				role="menuitem"
				className="ref-uterm-dropdown-item"
				onClick={onSelectAll}
			>
				{t('app.edit.selectAll')}
			</button>
		</div>
	);
}
