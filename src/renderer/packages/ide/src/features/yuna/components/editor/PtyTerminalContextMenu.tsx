import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import type { TFunction } from '../../i18n';

// 终端内右键菜单：纯展示，样式复用现有 ref-uterm-dropdown 系列类；
// 菜单项分组与排序对齐 VS Code TerminalInstanceContext（terminalMenus.ts）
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
	/** 清屏（VS Code: workbench.action.terminal.clear；未接线时隐藏该项） */
	onClear?: () => void;
	/** 运行选中文本（VS Code: workbench.action.terminal.runSelectedText；未接线时隐藏该项） */
	onRunSelectedText?: () => void;
	/** 重命名标签（VS Code: workbench.action.terminal.rename；未接线时隐藏该项） */
	onRename?: () => void;
	/** 终止会话（VS Code: workbench.action.terminal.kill；未接线时隐藏该项） */
	onKill?: () => void;
	/** 重启终端（VS Code: workbench.action.terminal.restart；未接线时隐藏该项） */
	onRestart?: () => void;
	/** 拆分终端（VS Code: workbench.action.terminal.split；未接线时隐藏该项） */
	onSplit?: () => void;
	/** 查找（VS Code: workbench.action.terminal.find；未接线时隐藏该项） */
	onFind?: () => void;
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
	onClear,
	onRunSelectedText,
	onRename,
	onKill,
	onRestart,
	onSplit,
	onFind,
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

	// 关闭监听：点击菜单外部、Escape、窗口失焦或尺寸变化均关闭菜单；
	// info Escape 用捕获阶段：右键打开菜单时焦点在 xterm 输入区，xterm 会在目标阶段吞掉 Escape，
	// 冒泡监听收不到（实机验证发现），捕获监听先于 xterm 处理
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
		document.addEventListener('keydown', onEscape, true);
		window.addEventListener('blur', onClose);
		window.addEventListener('resize', onClose);
		return () => {
			document.removeEventListener('mousedown', onPointerDown);
			document.removeEventListener('keydown', onEscape, true);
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
			<button
				type="button"
				role="menuitem"
				className="ref-uterm-dropdown-item"
				onClick={onSelectAll}
			>
				{t('app.edit.selectAll')}
			</button>
			{/* 运行选中文本 / 清屏组（VS Code 运行时菜单顺序：Run Selected Text In Active Terminal 在 Clear 之前，
			    且 Run Selected Text 仅在有选区时展示） */}
			{onClear || onRunSelectedText ? <div className="ref-uterm-dropdown-sep" role="separator" /> : null}
			{onRunSelectedText && hasSelection ? (
				<button
					type="button"
					role="menuitem"
					className="ref-uterm-dropdown-item"
					onClick={onRunSelectedText}
				>
					{t('app.editorTerminalMenu.runSelectedText')}
				</button>
			) : null}
			{onClear ? (
				<button
					type="button"
					role="menuitem"
					className="ref-uterm-dropdown-item"
					onClick={onClear}
				>
					{t('app.editorTerminalMenu.clear')}
				</button>
			) : null}
			{/* 重命名 / 终止会话 / 重启组（VS Code: Rename… + Kill Terminal + Restart Terminal） */}
			{onRename || onKill || onRestart ? <div className="ref-uterm-dropdown-sep" role="separator" /> : null}
			{onRename ? (
				<button
					type="button"
					role="menuitem"
					className="ref-uterm-dropdown-item"
					onClick={onRename}
				>
					{t('app.editorTerminalMenu.rename')}
				</button>
			) : null}
			{onKill ? (
				<button
					type="button"
					role="menuitem"
					className="ref-uterm-dropdown-item"
					onClick={onKill}
				>
					{t('app.editorTerminalMenu.kill')}
				</button>
			) : null}
			{onRestart ? (
				<button
					type="button"
					role="menuitem"
					className="ref-uterm-dropdown-item"
					onClick={onRestart}
				>
					{t('app.editorTerminalMenu.restart')}
				</button>
			) : null}
			{/* 拆分组（VS Code: Split Terminal；布局回调由视图层接线） */}
			{onSplit ? (
				<>
					<div className="ref-uterm-dropdown-sep" role="separator" />
					<button
						type="button"
						role="menuitem"
						className="ref-uterm-dropdown-item"
						onClick={onSplit}
					>
						{t('app.editorTerminalMenu.split')}
					</button>
				</>
			) : null}
			{/* 查找组（VS Code: Find） */}
			{onFind ? (
				<>
					<div className="ref-uterm-dropdown-sep" role="separator" />
					<button
						type="button"
						role="menuitem"
						className="ref-uterm-dropdown-item"
						onClick={onFind}
					>
						{t('app.editorTerminalMenu.find')}
					</button>
				</>
			) : null}
		</div>
	);
}
