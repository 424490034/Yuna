import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import type { Terminal as XTerm } from '@xterm/xterm';
import {
	buildRunRecentCommandItems,
	buildRunRecentDirectoryItems,
	filterRunRecentEntries,
	runRecentCommandText,
	type PtyTerminalRunRecentBridge,
	type RunRecentFilterMode,
	type RunRecentType,
} from '../pty/ptyTerminalRunRecent';
import {
	collapseTildePath,
	preparePathForShell,
	resolveTerminalShellPlatform,
} from '../pty/ptyTerminalShellPath';

// 「运行最近命令」hook 依赖：能力桥引用与终端容器（内部快捷键捕获落点）
export type PtyTerminalRunRecentDeps = {
	bridgeRef: MutableRefObject<PtyTerminalRunRecentBridge | null>;
	containerRef: MutableRefObject<HTMLDivElement | null>;
	/** 仅激活终端响应内部快捷键 */
	active: boolean;
};

/**
 * 「运行最近命令」hook（VS Code showRunRecentQuickPick 1:1）：
 * - 状态：打开类型（命令/目录）、输入过滤值、过滤模式（contiguous/fuzzy）、active 索引；
 * - 内部入口：Ctrl+Alt+R（Run Recent Command）/ Ctrl+G（Go to Recent Directory）——
 *   对齐 VS Code 非辅助技术默认键位；先挂容器捕获监听，未接全局快捷键表（留接线）；
 * - 过滤：按展示 label 连续/模糊匹配，空段剔除；
 * - active 联动：选中命令项时终端滚动 reveal 到该命令提示符行（上游 markTracker.revealRange
 *   的等价简化：以提示符行为锚点；先保存视口位置，隐藏/无命令时恢复）；
 * - accept：Enter 执行 / 按住 Alt 仅插入不执行（上游 quickPick.keyMods.alt）；目录项按
 *   上游 `cd ${preparePathForShell(dir)}` 语义组装；接受后滚到底并按需聚焦终端。
 */
export function usePtyTerminalRunRecent(deps: PtyTerminalRunRecentDeps): {
	/** 当前打开的浮层类型；null 表示关闭 */
	runRecent: RunRecentType | null;
	value: string;
	filterMode: RunRecentFilterMode;
	/** 过滤后的条目（分隔行 + 命令/目录项） */
	entries: ReturnType<typeof filterRunRecentEntries>;
	activeIndex: number;
	setValue: (value: string) => void;
	toggleFilterMode: () => void;
	setActiveIndex: (index: number) => void;
	accept: (altKey: boolean) => void;
	close: () => void;
	open: (type: RunRecentType) => void;
} {
	const { bridgeRef, containerRef, active } = deps;
	// 浮层打开状态：null = 关闭；命令/目录两种列表（上游 type: 'command' | 'cwd'）
	const [runRecent, setRunRecent] = useState<RunRecentType | null>(null);
	// 输入过滤值（上游 quickPick.value）
	const [value, setValueState] = useState('');
	// 过滤模式（上游 matchOnLabelMode，默认 contiguous，可切换 fuzzy）
	const [filterMode, setFilterMode] = useState<RunRecentFilterMode>('contiguous');
	// active 索引（上游 quickPick.activeItems[0]）
	const [activeIndex, setActiveIndexState] = useState(0);
	// 打开状态最新引用：容器捕获快捷键闭包读取
	const openRef = useRef<RunRecentType | null>(null);
	openRef.current = runRecent;
	// active 激活标记最新引用
	const activeRef = useRef(active);
	activeRef.current = active;
	// 滚动状态保存：active 项首次 reveal 前记录视口位置，隐藏时恢复（上游 markTracker.saveScrollState）
	const savedViewportRef = useRef<number | null>(null);

	// 打开浮层：空列表不开（上游 items.length === 0 时直接 return）
	const open = useCallback((type: RunRecentType) => {
		const bridge = bridgeRef.current;
		if (!bridge) {
			return;
		}
		const commands = bridge.getCommands();
		const directories = bridge.getRecentDirectories();
		const executingCommand = bridge.getExecutingCommand();
		const hasItems =
			type === 'command'
				? commands.length > 0 || !!executingCommand
				: directories.length > 0;
		if (!hasItems) {
			return;
		}
		setValueState('');
		setFilterMode('contiguous');
		setActiveIndexState(0);
		setRunRecent(type);
	}, [bridgeRef]);

	// 关闭浮层：恢复滚动状态（上游 onDidHide → restoreScrollState）
	const close = useCallback(() => {
		setRunRecent(null);
	}, []);

	// 条目构建 + 过滤（useMemo 依赖桥快照；打开状态下每次渲染重算保持最新命令历史）
	const entries = useMemo(() => {
		const bridge = bridgeRef.current;
		if (!bridge || !runRecent) {
			return [];
		}
		if (runRecent === 'command') {
			const built = buildRunRecentCommandItems(bridge.getCommands(), bridge.getExecutingCommand(), {
				// cwd 展示折叠（主目录数据源缺失时原样展示）
				describeCwd: (cwd) => collapseTildePath(cwd, undefined, '/'),
				executingCwd: bridge.getCwd(),
			});
			return filterRunRecentEntries(built, value, filterMode);
		}
		return filterRunRecentEntries(buildRunRecentDirectoryItems(bridge.getRecentDirectories()), value, filterMode);
	}, [runRecent, value, filterMode, bridgeRef]);

	// active 索引钳制：条目变化时回落到 0（上游 quickPick items 变化重置 active）
	useEffect(() => {
		setActiveIndexState((prev) => {
			const max = Math.max(0, entries.filter((entry) => entry.kind === 'item').length - 1);
			return prev > max ? 0 : prev;
		});
	}, [entries]);

	// active 联动终端滚动 reveal（上游 onDidChangeActive → markTracker.revealRange 等价）
	useEffect(() => {
		if (!runRecent) {
			return;
		}
		const bridge = bridgeRef.current;
		if (!bridge) {
			return;
		}
		const term: XTerm | undefined = bridge.term;
		const items = entries.filter((entry) => entry.kind === 'item');
		const item = items[activeIndex];
		const markerLine = item && item.kind === 'item' ? item.command?.marker?.line : undefined;
		if (item && item.kind === 'item' && item.command && typeof markerLine === 'number') {
			// 首次 reveal 前保存视口位置（上游 markTracker.saveScrollState）
			if (savedViewportRef.current === null) {
				savedViewportRef.current = term.buffer.active.viewportY;
			}
			// 以提示符起始行为锚点滚动（上游 revealRange 起点 = 提示符行）
			const promptLine = item.command.promptStartMarker?.line ?? markerLine;
			term.scrollToLine(Math.max(0, promptLine));
		} else {
			// 非命令项（目录项等）：恢复滚动状态
			restoreScrollState(term);
		}
	}, [runRecent, activeIndex, entries, bridgeRef]);

	// 恢复滚动状态
	const restoreScrollState = (term: XTerm): void => {
		if (savedViewportRef.current !== null) {
			term.scrollToLine(savedViewportRef.current);
		}
		savedViewportRef.current = null;
	};

	// 接受：Enter 执行 / Alt 仅插入（上游 onDidAccept 1:1）
	const accept = useCallback(
		(altKey: boolean) => {
			const bridge = bridgeRef.current;
			const items = entries.filter((entry) => entry.kind === 'item');
			const item = items[activeIndex];
			if (!bridge || !item || item.kind !== 'item') {
				close();
				return;
			}
			close();
			const term = bridge.term;
			// 上游：接受时清滚动标记并滚到底
			savedViewportRef.current = null;
			term.scrollToBottom();
			if (runRecent === 'cwd') {
				// 目录项：cd + 路径引用（上游 `cd ${await instance.preparePathForShell(dir)}`）
				const platform = resolveTerminalShellPlatform(
					document.documentElement.getAttribute('data-platform') ?? 'unknown',
				);
				const text = `cd ${preparePathForShell(item.rawLabel, { platform })}`;
				void runRecentCommandText(bridge, text, !altKey);
			} else {
				// 命令项：原文写入（执行/插入由 Alt 修饰决定）
				void runRecentCommandText(bridge, item.rawLabel, !altKey);
			}
			// 上游：Alt 插入后聚焦终端
			if (altKey) {
				term.focus();
			}
		},
		[activeIndex, bridgeRef, close, entries, runRecent],
	);

	// 过滤值 / 模式 / active 的稳定 setter
	const setValue = useCallback((next: string) => {
		setValueState(next);
		setActiveIndexState(0);
	}, []);
	const toggleFilterMode = useCallback(() => {
		setFilterMode((prev) => (prev === 'fuzzy' ? 'contiguous' : 'fuzzy'));
		setActiveIndexState(0);
	}, []);
	const setActiveIndex = useCallback((index: number) => {
		setActiveIndexState(index);
	}, []);

	// 内部快捷键入口：容器捕获阶段监听（VS Code 默认键位）
	// Ctrl+Alt+R → Run Recent Command；Ctrl+G → Go to Recent Directory。
	// 仅终端聚焦（事件目标在容器内）时触发；未接全局快捷键表，留主任务接线。
	useEffect(() => {
		const el = containerRef.current;
		if (!el) {
			return undefined;
		}
		const onKeyDownCapture = (event: KeyboardEvent): void => {
			if (!activeRef.current || openRef.current !== null) {
				return;
			}
			// 键位对齐 VS Code 非辅助技术默认：WinCtrl（macOS 亦为实体 Ctrl 键）+ Alt + R / Ctrl + G
			const isRunRecentCommand = event.ctrlKey && event.altKey && (event.key === 'r' || event.key === 'R');
			const isGoToRecentDirectory = event.ctrlKey && !event.altKey && !event.shiftKey && !event.metaKey && (event.key === 'g' || event.key === 'G');
			if (!isRunRecentCommand && !isGoToRecentDirectory) {
				return;
			}
			event.preventDefault();
			event.stopPropagation();
			open(isRunRecentCommand ? 'command' : 'cwd');
		};
		el.addEventListener('keydown', onKeyDownCapture, true);
		return () => {
			el.removeEventListener('keydown', onKeyDownCapture, true);
		};
	}, [containerRef, open]);

	// 关闭时恢复滚动（浮层卸载路径：上游 onDidHide）
	useEffect(() => {
		if (runRecent !== null) {
			return;
		}
		const bridge = bridgeRef.current;
		if (bridge && savedViewportRef.current !== null) {
			restoreScrollState(bridge.term);
		}
	}, [runRecent, bridgeRef]);

	return {
		runRecent,
		value,
		filterMode,
		entries,
		activeIndex,
		setValue,
		toggleFilterMode,
		setActiveIndex,
		accept,
		close,
		open,
	};
}
