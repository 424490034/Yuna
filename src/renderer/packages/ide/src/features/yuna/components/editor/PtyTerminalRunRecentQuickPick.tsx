import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import type { RunRecentEntry, RunRecentFilterMode, RunRecentType } from './pty/ptyTerminalRunRecent';
import { getTerminalInstanceMessage } from './terminalShared/terminalInstanceMessages';

/**
 * PtyTerminalRunRecentQuickPick — 「运行最近命令 / 最近目录」快速选择浮层。
 *
 * UI 复用项目现有浮层风格（ref-uterm-dropdown 系列类），行为对应 VS Code QuickPick：
 * - 输入过滤（连续/模糊模式切换开关）、上下键导航、Enter 执行 / 按住 Alt 仅插入；
 * - Escape 关闭；点击条目等同接受（Alt 修饰跟随点击事件）；
 * - active 项滚动终端联动由 hook 层负责，本组件仅上报 active 变化。
 */

export type PtyTerminalRunRecentQuickPickProps = {
	locale: string;
	type: RunRecentType;
	value: string;
	filterMode: RunRecentFilterMode;
	entries: readonly RunRecentEntry[];
	/** active 索引（按条目计，跳过分隔行） */
	activeIndex: number;
	onValueChange(value: string): void;
	onFilterModeToggle(): void;
	onActiveIndexChange(index: number): void;
	/** 接受：altKey = true 时仅插入不执行（上游 quickPick.keyMods.alt） */
	onAccept(altKey: boolean): void;
	onClose(): void;
};

/** 条目计数（active 索引以条目为单位） */
function countItems(entries: readonly RunRecentEntry[]): number {
	return entries.reduce((count, entry) => (entry.kind === 'item' ? count + 1 : count), 0);
}

export function PtyTerminalRunRecentQuickPick({
	locale,
	type,
	value,
	filterMode,
	entries,
	activeIndex,
	onValueChange,
	onFilterModeToggle,
	onActiveIndexChange,
	onAccept,
	onClose,
}: PtyTerminalRunRecentQuickPickProps) {
	// 浮层节点引用：输入框聚焦与外部点击关闭判定
	const inputRef = useRef<HTMLInputElement | null>(null);
	const rootRef = useRef<HTMLDivElement | null>(null);
	// 视口钳制落点（与右键菜单同策略：挂载后按实测尺寸修正）
	const [position, setPosition] = useState<{ left: number; top: number }>(() => ({
		left: 0,
		top: 12,
	}));

	const placeholder =
		type === 'command'
			? getTerminalInstanceMessage(locale, 'terminalInstance.runRecent.commandPlaceholder')
			: getTerminalInstanceMessage(locale, 'terminalInstance.runRecent.directoryPlaceholder');
	const currentSessionLabel = getTerminalInstanceMessage(locale, 'terminalInstance.runRecent.currentSession');
	const fuzzyLabel = getTerminalInstanceMessage(locale, 'terminalInstance.runRecent.fuzzy');

	// 挂载即聚焦输入框并全选（上游 quickPick 打开后输入框就绪）
	useEffect(() => {
		const id = requestAnimationFrame(() => {
			inputRef.current?.focus();
			inputRef.current?.select();
		});
		return () => cancelAnimationFrame(id);
	}, []);

	// 布局阶段按实测尺寸钳制到容器视口内（与右键菜单钳制策略一致）
	useLayoutEffect(() => {
		const el = rootRef.current;
		if (!el) {
			return;
		}
		const rect = el.getBoundingClientRect();
		const host = el.parentElement;
		if (!host) {
			return;
		}
		const hostRect = host.getBoundingClientRect();
		const left = Math.max(8, (hostRect.width - rect.width) / 2);
		const top = 12;
		setPosition({ left, top });
	}, []);

	// 输入框键盘：上下导航 / Enter 接受 / Escape 关闭（上游 QuickPick 键盘语义）
	const onInputKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>): void => {
		const itemCount = countItems(entries);
		if (event.key === 'ArrowDown') {
			event.preventDefault();
			if (itemCount > 0) {
				onActiveIndexChange((activeIndex + 1) % itemCount);
			}
			return;
		}
		if (event.key === 'ArrowUp') {
			event.preventDefault();
			if (itemCount > 0) {
				onActiveIndexChange((activeIndex - 1 + itemCount) % itemCount);
			}
			return;
		}
		if (event.key === 'Enter') {
			event.preventDefault();
			// 按住 Alt 接受 = 仅插入不执行（上游 quickPick.keyMods.alt）
			onAccept(event.altKey);
			return;
		}
		if (event.key === 'Escape') {
			event.preventDefault();
			onClose();
		}
	};

	// 外部点击 / 窗口失焦关闭（与右键菜单关闭策略一致）
	useEffect(() => {
		const onPointerDown = (event: MouseEvent): void => {
			const target = event.target as HTMLElement | null;
			if (target?.closest('.ref-uterm-quickpick')) {
				return;
			}
			onClose();
		};
		window.addEventListener('blur', onClose);
		document.addEventListener('mousedown', onPointerDown);
		return () => {
			window.removeEventListener('blur', onClose);
			document.removeEventListener('mousedown', onPointerDown);
		};
	}, [onClose]);

	// 浮层定位：居中靠顶；条目区独立滚动
	const style: CSSProperties = {
		left: position.left,
		top: position.top,
		right: 'auto',
		width: 'min(640px, calc(100% - 32px))',
		maxHeight: '72%',
		display: 'flex',
		flexDirection: 'column',
	};

	// 条目渲染：分隔行（分组标题）+ 命令/目录项；active 高亮走内联样式（浮层类无选中态）
	let itemIndex = -1;

	return (
		<div
			ref={rootRef}
			className="ref-uterm-dropdown ref-uterm-quickpick"
			role="dialog"
			aria-label={placeholder}
			style={style}
		>
			<div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '0 2px 6px' }}>
				<input
					ref={inputRef}
					className="ref-uterm-findbar-input"
					type="text"
					value={value}
					placeholder={placeholder}
					onChange={(event) => onValueChange(event.target.value)}
					onKeyDown={onInputKeyDown}
				/>
				{/* 过滤模式切换（上游 quickPick 的 fuzzy toggle；激活态内联标识） */}
				<button
					type="button"
					className="ref-uterm-findbar-btn"
					title={fuzzyLabel}
					aria-pressed={filterMode === 'fuzzy'}
					style={
						filterMode === 'fuzzy'
							? { background: 'color-mix(in srgb, var(--void-accent-cool) 22%, transparent)' }
							: undefined
					}
					onClick={onFilterModeToggle}
				>
					{fuzzyLabel}
				</button>
			</div>
			<div style={{ overflowY: 'auto', minHeight: 0, overscrollBehavior: 'contain' }}>
				{entries.map((entry, index) => {
					if (entry.kind === 'separator') {
						return (
							<div key={`sep-${index}`} className="ref-uterm-dropdown-label">
								{/* 分隔行文案为消息键（currentSession），按语言解析 */}
								{entry.label === 'currentSession' ? currentSessionLabel : entry.label}
							</div>
						);
					}
					itemIndex += 1;
					const active = itemIndex === activeIndex;
					return (
						<button
							key={`${entry.label}-${index}`}
							type="button"
							role="option"
							aria-selected={active}
							className="ref-uterm-dropdown-item ref-uterm-dropdown-item--stack"
							style={active ? { background: 'color-mix(in srgb, var(--void-accent-cool) 18%, transparent)' } : undefined}
							onMouseEnter={() => onActiveIndexChange(itemIndex)}
							onClick={(event) => onAccept(event.altKey)}
						>
							<span>{entry.label}</span>
							{entry.description ? (
								<span className="ref-uterm-dropdown-item-meta">{entry.description}</span>
							) : null}
						</button>
					);
				})}
				{countItems(entries) === 0 ? (
					<div className="ref-uterm-dropdown-item-meta" style={{ padding: '8px 10px' }}>
						{getTerminalInstanceMessage(locale, 'terminalInstance.find.noResults')}
					</div>
				) : null}
			</div>
		</div>
	);
}
