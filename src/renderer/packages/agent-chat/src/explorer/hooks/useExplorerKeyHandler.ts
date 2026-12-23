/**
 * useExplorerKeyHandler — 资源管理器树键盘处理器（type-ahead 与段导航标记的持有者）。
 * 语义执行体在 explorerKeyActions，本 hook 只维护跨事件状态与稳定回调。
 */

import { useCallback, useEffect, useRef } from 'react';
import type { RefObject } from 'react';
import { createTypeAhead, type ExplorerSelectionState, type TypeAhead } from '../behaviorTable';
import { handleExplorerTreeKeyDown } from '../explorerKeyActions';
import type { ExplorerRow } from '../flattenRows';
import type { ExplorerClipboardState } from '../types';
import type { UseExplorerSegmentNavResult } from './useExplorerSegmentNav';

/** 键盘执行体上下文（当前状态快照 + 动作闭包） */
export type ExplorerKeyActionContext = {
	/** 是否处于内联编辑态 */
	inlineEditing: boolean;
	/** 取消内联编辑 */
	cancelInlineEdit: () => void;
	/** 选择状态 */
	selection: ExplorerSelectionState;
	/** 更新选择状态 */
	setSelection: (s: ExplorerSelectionState) => void;
	/** 行 key → 可见行索引 */
	keyIndex: Map<string, number>;
	/** 当前可见行 */
	visibleRows: ExplorerRow[];
	/** 行是否展开 */
	isRowExpanded: (row: ExplorerRow) => boolean;
	/** 切换行展开 */
	toggleRowExpanded: (row: ExplorerRow) => void;
	/** 文件打开回调 */
	onOpenFile: (rel: string, rootKey?: string, opts?: { pinned?: boolean; preserveFocus?: boolean }) => void;
	/** Enter 打开后聚焦编辑器 */
	focusEditor?: () => void;
	/** 聚焦并单选索引行 */
	focusIndex: (index: number) => void;
	/** 聚焦父行 */
	focusParentOf: (row: ExplorerRow) => void;
	/** 开启行重命名内联编辑 */
	beginRename: (row: ExplorerRow) => void;
	/** 剪贴板动作 */
	handleClipboard: (op: 'copy' | 'cut' | 'paste', row: ExplorerRow | null) => void;
	/** 删除请求（permanent=是否永久删除） */
	requestDelete: (permanent: boolean) => void;
	/** 打开过滤查找 */
	openFilter: () => void;
	/** 共享剪贴板状态 */
	clipboard: ExplorerClipboardState;
	/** 取消剪切态 */
	handleCancelCut: () => void;
	/** 查找框是否打开 */
	filterOpen: boolean;
	/** 过滤输入即时值 */
	filterDraft: string;
	/** Esc 清空过滤 */
	handleFilterEscape: () => void;
	/** 执行撤销 */
	runUndo: () => void;
	/** 执行重做 */
	runRedo: () => void;
	/** 压缩链分段导航 */
	segmentNav: UseExplorerSegmentNavResult;
	/** 删除时使用回收站（files.enableTrash） */
	filesEnableTrash?: boolean;
	/** 行级只读判定 */
	isRowReadonly: (row: ExplorerRow) => boolean;
	/** 树滚动容器 */
	containerRef: RefObject<HTMLDivElement | null>;
	/** 固定行高 */
	rowHeight: number;
	/** type-ahead 匹配器 */
	typeAhead: TypeAhead;
	/** 显式段导航标记（Esc 优先清段焦点） */
	segmentExplicitRef: RefObject<string | null>;
};

/** hook 参数（执行体上下文去掉 hook 内部持有的两项） */
export type UseExplorerKeyHandlerParams = Omit<ExplorerKeyActionContext, 'typeAhead' | 'segmentExplicitRef'>;

/** hook 产出 */
export type ExplorerKeyHandler = {
	/** 树容器键盘处理器 */
	onKeyDown: (e: React.KeyboardEvent) => void;
};

/**
 * 创建树键盘处理器。
 * @param p 状态快照与动作闭包
 */
export function useExplorerKeyHandler(p: UseExplorerKeyHandlerParams): ExplorerKeyHandler {
	/** 最新参数快照（避免处理器随每次渲染重建） */
	const paramsRef = useRef(p);
	paramsRef.current = p;
	/** 行标签快照（type-ahead 读取最新 rows） */
	const rowsRef = useRef(p.visibleRows);
	rowsRef.current = p.visibleRows;
	/** type-ahead 匹配器（800ms 重置） */
	const typeAheadRef = useRef(createTypeAhead(() => rowsRef.current.map((r) => r.node.name)));
	/** 压缩链是否发生过显式段导航（默认末段时 Esc 优先清空树选择） */
	const segmentExplicitRef = useRef<string | null>(null);

	// 焦点行切换后重置压缩链显式导航标记（默认末段 Esc 应优先清空树选择）
	useEffect(() => {
		segmentExplicitRef.current = null;
	}, [p.selection.focusKey]);

	/** 键盘处理器（读取最新参数快照执行语义） */
	const onKeyDown = useCallback((e: React.KeyboardEvent) => {
		handleExplorerTreeKeyDown(e, { ...paramsRef.current, typeAhead: typeAheadRef.current, segmentExplicitRef });
	}, []);

	return { onKeyDown };
}
