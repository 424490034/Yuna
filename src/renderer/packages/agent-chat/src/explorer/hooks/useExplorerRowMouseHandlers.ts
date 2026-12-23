/**
 * useExplorerRowMouseHandlers — 资源管理器鼠标事件语义（单击/双击/中键/右键）。
 * 依赖行状态原语与选择状态，不持有额外状态。
 */

import React, { useCallback } from 'react';
import type { RefObject } from 'react';
import { applyRowClick, type ExplorerSelectionState } from '../behaviorTable';
import type { ExplorerRow } from '../flattenRows';
import type { ExplorerMenuState } from '../ExplorerContextMenu';
import type { ExplorerClickMode } from '../explorerSettings';
import type { ExplorerInlineEdit } from '../types';
import type { ExplorerRowState } from './useExplorerRowState';

/** hook 参数 */
export type UseExplorerRowMouseHandlersParams = {
	/** 行状态原语 */
	rowState: ExplorerRowState;
	/** 当前可见行 */
	visibleRows: ExplorerRow[];
	/** 选择状态 */
	selection: ExplorerSelectionState;
	/** 更新选择状态 */
	setSelection: (s: ExplorerSelectionState) => void;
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
	/** 树滚动容器（焦点收拢目标） */
	containerRef: RefObject<HTMLDivElement | null>;
	/** 打开右键菜单 */
	setMenu: (menu: ExplorerMenuState | null) => void;
};

/** hook 产出 */
export type ExplorerRowMouseHandlers = {
	/** 单击处理 */
	onRowClick: (e: React.MouseEvent) => void;
	/** 双击处理 */
	onRowDoubleClick: (e: React.MouseEvent) => void;
	/** 中键处理 */
	onRowAuxClick: (e: React.MouseEvent) => void;
	/** 右键处理 */
	onRowContextMenu: (e: React.MouseEvent) => void;
};

/**
 * 创建鼠标事件语义处理器。
 * @param p 行状态原语、选择状态与视图设置
 */
export function useExplorerRowMouseHandlers(p: UseExplorerRowMouseHandlersParams): ExplorerRowMouseHandlers {
	const { rowFromEvent, toggleRowExpanded, isTwistieTarget } = p.rowState;

	/** 单击：选择语义 + 文件打开/目录展开（按 openMode/expandMode 设置分派） */
	const onRowClick = useCallback(
		(e: React.MouseEvent) => {
			// 内联输入框内的点击不参与树选择
			if ((e.target as HTMLElement | null)?.closest('input')) {
				return;
			}
			// 双击的第二段点击交给双击处理器，避免目录展开/文件打开被执行两次
			if (e.detail > 1) {
				return;
			}
			const hit = rowFromEvent(e);
			if (!hit) {
				// 空白区单选清除（编辑器资源管理器空白点击语义）
				p.setSelection({ focusKey: null, selected: new Set(), anchorKey: null });
				p.containerRef.current?.focus();
				return;
			}
			if (p.inlineEditing) {
				return;
			}
			p.setSelection(applyRowClick(p.visibleRows, p.selection, hit.index, { ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey }));
			// 点击后焦点收拢到树容器（行 draggable 时浏览器在 mousedown 阶段把焦点重置回 body）
			if (document.activeElement !== p.containerRef.current && !document.querySelector('.monaco-inputbox input')) {
				p.containerRef.current?.focus();
			}
			if (e.shiftKey || hit.row.isTruncationMarker) {
				return;
			}
			const twistie = isTwistieTarget(e.target);
			// Ctrl/Cmd+单击文件：在侧边打开（编辑器资源管理器资源导航语义）
			if ((e.ctrlKey || e.metaKey) && hit.row.node.kind === 'file') {
				p.actionsOf(hit.row.node.rootKey)?.openToSide(hit.row.node.rel);
				return;
			}
			if (e.ctrlKey || e.metaKey) {
				return;
			}
			if (hit.row.node.kind === 'dir' || hit.row.nestedCount > 0) {
				if (twistie || p.expandMode === 'singleClick') {
					toggleRowExpanded(hit.row);
				}
				return;
			}
			if (p.openMode === 'singleClick') {
				p.onOpenFile(hit.row.node.rel, hit.row.node.rootKey);
			}
		},
		[rowFromEvent, isTwistieTarget, toggleRowExpanded, p],
	);

	/** 双击：文件固定打开；目录在 doubleClick 展开模式下切换（单击模式已处理，避免二次反转） */
	const onRowDoubleClick = useCallback(
		(e: React.MouseEvent) => {
			// 内联输入框内的双击不触发树新建
			if ((e.target as HTMLElement | null)?.closest('input')) {
				return;
			}
			const hit = rowFromEvent(e);
			if (!hit) {
				// 空白区双击新建文件（workbench.list.scrollByPage=false 语义）
				if (p.actionsOf(p.focusRootKey)) {
					p.beginInlineEdit({ kind: 'new-file', parentRel: '', rootKey: p.focusRootKey });
				}
				return;
			}
			if (hit.row.isTruncationMarker) {
				return;
			}
			if (hit.row.node.kind === 'dir' || hit.row.nestedCount > 0) {
				if (p.expandMode === 'doubleClick' && !isTwistieTarget(e.target)) {
					toggleRowExpanded(hit.row);
				}
				return;
			}
			p.onOpenFile(hit.row.node.rel, hit.row.node.rootKey, { pinned: true });
		},
		[rowFromEvent, isTwistieTarget, toggleRowExpanded, p],
	);

	/** 中键：文件固定打开，目录展开（编辑器资源管理器中键固定语义） */
	const onRowAuxClick = useCallback(
		(e: React.MouseEvent) => {
			if (e.button !== 1) {
				return;
			}
			const hit = rowFromEvent(e);
			if (!hit || hit.row.isTruncationMarker) {
				return;
			}
			e.preventDefault();
			if (hit.row.node.kind === 'dir') {
				toggleRowExpanded(hit.row);
			} else {
				p.onOpenFile(hit.row.node.rel, hit.row.node.rootKey, { pinned: true });
			}
		},
		[rowFromEvent, toggleRowExpanded, p],
	);

	/** 右键：未选中行先单选该行（VS Code 语义）并打开菜单 */
	const onRowContextMenu = useCallback(
		(e: React.MouseEvent) => {
			const hit = rowFromEvent(e);
			if (!hit) {
				return;
			}
			e.preventDefault();
			e.stopPropagation();
			if (!p.selection.selected.has(hit.row.key)) {
				p.setSelection({ focusKey: hit.row.key, selected: new Set([hit.row.key]), anchorKey: hit.row.key });
			}
			p.setMenu({ x: e.clientX, y: e.clientY, row: hit.row.isTruncationMarker ? null : hit.row });
		},
		[rowFromEvent, p],
	);

	return { onRowClick, onRowDoubleClick, onRowAuxClick, onRowContextMenu };
}
