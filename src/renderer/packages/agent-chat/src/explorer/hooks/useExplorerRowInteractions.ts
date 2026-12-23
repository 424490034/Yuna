/**
 * useExplorerRowInteractions — 资源管理器行交互编排入口。
 * 状态原语与鼠标语义分别由 useExplorerRowState / useExplorerRowMouseHandlers 承担，本 hook 只做组合。
 */

import type { RefObject } from 'react';
import type { ExplorerSelectionState } from '../behaviorTable';
import type { ExplorerRow } from '../flattenRows';
import type { ExplorerMenuState } from '../ExplorerContextMenu';
import type { ExplorerClickMode } from '../explorerSettings';
import type { ExplorerInlineEdit } from '../types';
import { useExplorerRowState, type ExplorerRowState } from './useExplorerRowState';
import { useExplorerRowMouseHandlers, type ExplorerRowMouseHandlers } from './useExplorerRowMouseHandlers';

/** hook 参数 */
export type UseExplorerRowInteractionsParams = {
	/** 当前可见行 */
	visibleRows: ExplorerRow[];
	/** 选择状态 */
	selection: ExplorerSelectionState;
	/** 更新选择状态 */
	setSelection: (s: ExplorerSelectionState) => void;
	/** 行 key → 可见行索引 */
	keyIndex: Map<string, number>;
	/** 展开状态键集合 */
	expanded: ReadonlySet<string>;
	/** 切换目录展开（懒加载） */
	toggleDir: (rootKey: string, rel: string) => void;
	/** 切换展开键（文件嵌套行） */
	toggleExpandedKey: (key: string) => void;
	/** 标记目录行加载中 */
	markPendingDir: (key: string) => void;
	/** 按根解析动作集 */
	actionsOf: (rootKey: string | undefined) => { openToSide: (rel: string) => void } | null;
	/** 文件打开回调 */
	onOpenFile: (rel: string, rootKey?: string, opts?: { pinned?: boolean; preserveFocus?: boolean }) => void;
	/** 是否处于内联编辑态 */
	inlineEditing: boolean;
	/** 开启内联编辑 */
	beginInlineEdit: (edit: Exclude<ExplorerInlineEdit, null>) => void;
	/** 无行上下文时的焦点根键 */
	focusRootKey: string;
	/** 单击/双击展开模式 */
	expandMode: ExplorerClickMode;
	/** 单击/双击打开模式 */
	openMode: ExplorerClickMode;
	/** 文件嵌套默认展开 */
	fileNestingExpand: boolean;
	/** 树滚动容器（焦点收拢目标） */
	containerRef: RefObject<HTMLDivElement | null>;
	/** 打开右键菜单 */
	setMenu: (menu: ExplorerMenuState | null) => void;
};

/** hook 产出 */
export type ExplorerRowInteractions = ExplorerRowState & ExplorerRowMouseHandlers;

/**
 * 创建行交互编排器。
 * @param p 行数据、选择状态与视图设置
 */
export function useExplorerRowInteractions(p: UseExplorerRowInteractionsParams): ExplorerRowInteractions {
	/** 行状态与定位原语 */
	const rowState = useExplorerRowState({
		visibleRows: p.visibleRows,
		selection: p.selection,
		setSelection: p.setSelection,
		keyIndex: p.keyIndex,
		expanded: p.expanded,
		toggleDir: p.toggleDir,
		toggleExpandedKey: p.toggleExpandedKey,
		markPendingDir: p.markPendingDir,
		fileNestingExpand: p.fileNestingExpand,
	});
	/** 鼠标事件语义 */
	const mouseHandlers = useExplorerRowMouseHandlers({
		rowState,
		visibleRows: p.visibleRows,
		selection: p.selection,
		setSelection: p.setSelection,
		actionsOf: p.actionsOf,
		onOpenFile: p.onOpenFile,
		inlineEditing: p.inlineEditing,
		beginInlineEdit: p.beginInlineEdit,
		focusRootKey: p.focusRootKey,
		expandMode: p.expandMode,
		openMode: p.openMode,
		containerRef: p.containerRef,
		setMenu: p.setMenu,
	});
	return { ...rowState, ...mouseHandlers };
}
