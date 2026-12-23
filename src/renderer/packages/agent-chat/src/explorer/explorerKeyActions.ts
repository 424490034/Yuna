/**
 * explorerKeyActions — 资源管理器树键盘语义执行体（纯接线，不持有 React 状态）。
 * 由 useExplorerKeyHandler 注入当前行快照、动作闭包与 type-ahead 匹配器后调用。
 */

import type React from 'react';
import { applyRowClick, dispatchKey } from './behaviorTable';
import type { ExplorerKeyActionContext } from './hooks/useExplorerKeyHandler';

/**
 * 执行树键盘语义（焦点移动/展开/打开/重命名/删除/剪贴板/查找/撤销/Esc/type-ahead）。
 * @param e 键盘事件
 * @param ctx 状态快照与动作闭包
 */
export function handleExplorerTreeKeyDown(e: React.KeyboardEvent, ctx: ExplorerKeyActionContext): void {
	// 内联编辑中不处理树级键盘（输入行自身接管 Enter/Escape/F2）
	if (ctx.inlineEditing) {
		return;
	}
	const action = dispatchKey(e.key, { ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey, alt: e.altKey });
	const cur = ctx.selection.focusKey ? ctx.keyIndex.get(ctx.selection.focusKey) ?? -1 : -1;
	const curRow = cur >= 0 ? ctx.visibleRows[cur] : null;
	// 压缩链行：←/→ 优先段间移动、Home/End 直落首末段，边界退化为原有树行为
	if (curRow && curRow.trail.length > 1) {
		const segAction =
			action.type === 'expand-or-descend' || action.type === 'collapse-or-ascend' || action.type === 'focus-first' || action.type === 'focus-last'
				? action.type
				: null;
		if (segAction && ctx.segmentNav.applyKey(curRow.key, curRow.trail.length, segAction)) {
			// 记录显式段导航：Esc 时先清段焦点而非直接清空树选择
			ctx.segmentExplicitRef.current = curRow.key;
			e.preventDefault();
			return;
		}
	}
	switch (action.type) {
		case 'focus-move': {
			const base = cur < 0 ? (action.delta > 0 ? -1 : 0) : cur;
			ctx.focusIndex(base + action.delta);
			e.preventDefault();
			return;
		}
		case 'focus-first': {
			ctx.focusIndex(0);
			e.preventDefault();
			return;
		}
		case 'focus-last': {
			ctx.focusIndex(ctx.visibleRows.length - 1);
			e.preventDefault();
			return;
		}
		case 'expand-or-descend': {
			if (curRow && (curRow.node.kind === 'dir' || curRow.nestedCount > 0) && !ctx.isRowExpanded(curRow)) {
				ctx.toggleRowExpanded(curRow);
			} else {
				ctx.focusIndex(cur + 1);
			}
			e.preventDefault();
			return;
		}
		case 'collapse-or-ascend': {
			if (curRow && (curRow.node.kind === 'dir' || curRow.nestedCount > 0) && ctx.isRowExpanded(curRow)) {
				ctx.toggleRowExpanded(curRow);
			} else if (curRow) {
				ctx.focusParentOf(curRow);
			}
			e.preventDefault();
			return;
		}
		case 'open': {
			if (curRow && !curRow.isTruncationMarker) {
				if (curRow.node.kind === 'dir') {
					ctx.toggleRowExpanded(curRow);
				} else {
					ctx.onOpenFile(curRow.node.rel, curRow.node.rootKey);
					// Enter 打开后让编辑器获得焦点（Space 预览不走此路径）
					ctx.focusEditor?.();
				}
			}
			e.preventDefault();
			return;
		}
		case 'preview-open': {
			if (curRow && !curRow.isTruncationMarker) {
				if (curRow.node.kind === 'dir' || curRow.nestedCount > 0) {
					ctx.toggleRowExpanded(curRow);
				} else {
					// 预览打开后把焦点留在树容器，不抢占编辑器焦点
					ctx.onOpenFile(curRow.node.rel, curRow.node.rootKey);
					window.setTimeout(() => ctx.containerRef.current?.focus(), 0);
				}
			}
			e.preventDefault();
			return;
		}
		case 'toggle-select': {
			if (curRow) {
				ctx.setSelection(applyRowClick(ctx.visibleRows, ctx.selection, cur, { ctrl: true, shift: false }));
			}
			e.preventDefault();
			return;
		}
		case 'select-all': {
			if (ctx.visibleRows.length > 0) {
				// 全选可见行（焦点行保持不变）
				ctx.setSelection({
					focusKey: ctx.selection.focusKey ?? ctx.visibleRows[0].key,
					selected: new Set(ctx.visibleRows.map((row) => row.key)),
					anchorKey: ctx.selection.anchorKey ?? ctx.visibleRows[0].key,
				});
			}
			e.preventDefault();
			return;
		}
		case 'page-move': {
			// 视口可容纳行数（无布局高度时按 10 行兜底）
			const viewportHeight = ctx.containerRef.current?.clientHeight ?? 0;
			const pageSize = Math.max(1, Math.floor((viewportHeight > 0 ? viewportHeight : ctx.rowHeight * 10) / ctx.rowHeight));
			const base = cur < 0 ? 0 : cur;
			ctx.focusIndex(base + action.direction * pageSize);
			e.preventDefault();
			return;
		}
		case 'find': {
			ctx.openFilter();
			e.preventDefault();
			return;
		}
		case 'begin-rename': {
			// 根行/只读行不可重命名
			if (curRow && !curRow.isTruncationMarker && curRow.node.rel !== '' && ctx.selection.selected.size === 1 && !ctx.isRowReadonly(curRow)) {
				ctx.beginRename(curRow);
			}
			e.preventDefault();
			return;
		}
		case 'begin-delete': {
			// 默认动作随 files.enableTrash 变化；Shift 与默认语义相反（回收站 ↔ 永久删除）
			const defaultPermanent = ctx.filesEnableTrash === false;
			ctx.requestDelete(e.shiftKey ? !defaultPermanent : defaultPermanent);
			e.preventDefault();
			return;
		}
		case 'clipboard': {
			ctx.handleClipboard(action.op, curRow);
			e.preventDefault();
			return;
		}
		case 'undo': {
			ctx.runUndo();
			e.preventDefault();
			return;
		}
		case 'redo': {
			ctx.runRedo();
			e.preventDefault();
			return;
		}
		case 'escape': {
			// 优先级：显式段导航后的段焦点清除 → 剪切态取消 → 过滤清空 → 清空树选择
			if (ctx.segmentNav.state && ctx.segmentExplicitRef.current === ctx.segmentNav.state.key) {
				ctx.segmentNav.clear();
				ctx.segmentExplicitRef.current = null;
				e.preventDefault();
				return;
			}
			if (ctx.clipboard?.mode === 'cut') {
				ctx.handleCancelCut();
				e.preventDefault();
				return;
			}
			if (ctx.filterOpen || ctx.filterDraft !== '') {
				ctx.handleFilterEscape();
				e.preventDefault();
				return;
			}
			// 无内联编辑/过滤/剪切：清空树选择
			if (ctx.selection.selected.size > 0 || ctx.selection.focusKey) {
				ctx.setSelection({ focusKey: null, selected: new Set(), anchorKey: null });
				e.preventDefault();
				return;
			}
			ctx.cancelInlineEdit();
			return;
		}
		default:
			break;
	}
	// type-ahead：可打印单字符命中行
	if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
		const hit = ctx.typeAhead.onChar(e.key);
		if (hit !== null) {
			ctx.focusIndex(hit);
			e.preventDefault();
		}
	}
}


