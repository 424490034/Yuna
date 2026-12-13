import { useCallback, useEffect, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import type { PtyTerminalControls } from '../pty/ptyTerminalInputWiring';

// 右键菜单 hook：打开 / 关闭 / 菜单操作与运行时控制桥接
export function usePtyTerminalContextMenu(params: { active: boolean }): {
	contextMenu: { x: number; y: number } | null;
	openContextMenu: (x: number, y: number) => void;
	closeContextMenu: () => void;
	controlsRef: MutableRefObject<PtyTerminalControls | null>;
	onContextMenuCopy: () => void;
	onContextMenuPaste: () => void;
	onContextMenuSelectAll: () => void;
	/** 清屏（VS Code: workbench.action.terminal.clear；能力未接线时不响应） */
	onContextMenuClear: () => void;
	/** 运行选中文本（VS Code: workbench.action.terminal.runSelectedText；能力未接线时不响应） */
	onContextMenuRunSelectedText: () => void;
	/** 打开查找（VS Code: workbench.action.terminal.find；能力未接线时不响应） */
	onContextMenuFind: () => void;
} {
	const { active } = params;
	// 右键菜单打开位置（null 表示关闭）
	const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);
	// 运行时控制桥接：供右键菜单触发复制 / 粘贴 / 全选
	const controlsRef = useRef<PtyTerminalControls | null>(null);

	// 在指定坐标打开右键菜单（由终端输入装配调用）
	const openContextMenu = useCallback((x: number, y: number) => {
		setContextMenu({ x, y });
	}, []);

	// 关闭右键菜单（稳定引用，避免子组件监听反复重建）
	const closeContextMenu = useCallback(() => setContextMenu(null), []);

	// 右键菜单：复制选中内容并关闭菜单
	const onContextMenuCopy = useCallback(() => {
		void controlsRef.current?.copySelection();
		setContextMenu(null);
	}, []);

	// 右键菜单：从剪贴板粘贴并关闭菜单
	const onContextMenuPaste = useCallback(() => {
		void controlsRef.current?.pasteFromClipboard();
		setContextMenu(null);
	}, []);

	// 右键菜单：全选并关闭菜单
	const onContextMenuSelectAll = useCallback(() => {
		controlsRef.current?.selectAll();
		setContextMenu(null);
	}, []);

	// 右键菜单：清屏并关闭菜单（能力未接线时不响应，仍关闭菜单）
	const onContextMenuClear = useCallback(() => {
		controlsRef.current?.clear?.();
		setContextMenu(null);
	}, []);

	// 右键菜单：运行选中文本并关闭菜单（能力未接线时不响应，仍关闭菜单）
	const onContextMenuRunSelectedText = useCallback(() => {
		void controlsRef.current?.runSelectedText?.();
		setContextMenu(null);
	}, []);

	// 右键菜单：打开查找并关闭菜单（能力未接线时不响应，仍关闭菜单）
	const onContextMenuFind = useCallback(() => {
		controlsRef.current?.openFind?.();
		setContextMenu(null);
	}, []);

	// 终端切为非激活标签时关闭右键菜单，避免残留菜单遮挡
	useEffect(() => {
		if (!active) {
			setContextMenu(null);
		}
	}, [active]);

	return {
		contextMenu,
		openContextMenu,
		closeContextMenu,
		controlsRef,
		onContextMenuCopy,
		onContextMenuPaste,
		onContextMenuSelectAll,
		onContextMenuClear,
		onContextMenuRunSelectedText,
		onContextMenuFind,
	};
}
