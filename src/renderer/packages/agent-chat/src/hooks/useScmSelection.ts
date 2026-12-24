import { useCallback, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent } from 'react';
import { moveFocus, rangeSelect, toggleSelected } from '../utils/scmSelection';

/**
 * SCM 变更列表多选与键盘导览（组级）：Ctrl 切换、Shift 范围、方向键移动焦点。
 *
 * - 单击：单选并把焦点移到该项（是否打开 Diff 由行自身决定）
 * - Ctrl/Cmd+单击：切换该项的多选态
 * - Shift+单击：从锚点项到目标项按「可见顺序」范围选择
 * - ↑/↓：移动行焦点（Shift 同时范围扩展）；Escape：清空选择
 *
 * 可见顺序取自容器内 `.ref-scm-row[data-rel]` 的 DOM 顺序，与视觉顺序一致。
 */

/** 取容器内可见变更行的 rel（DOM 顺序） */
function visibleRels(container: HTMLElement | null): string[] {
	if (!container) {
		return [];
	}
	return Array.from(container.querySelectorAll<HTMLElement>('.ref-scm-row[data-rel]')).map((el) => el.dataset.rel ?? '');
}

/** 选中态与交互回调（由组组件装配，透传到行） */
export interface ScmSelectionApi {
	/** 当前选中集合 */
	selectedRels: ReadonlySet<string>;
	/** 当前焦点行 rel（键盘导览） */
	focusRel: string | null;
	/** 行是否选中 */
	isSelected: (rel: string) => boolean;
	/** 行点击分流（Ctrl 切换 / Shift 范围 / 普通单击单选） */
	onRowClick: (rel: string, e: ReactMouseEvent, container: HTMLElement | null) => void;
	/** 键盘导览（返回是否已处理该键） */
	onKeyDown: (e: ReactKeyboardEvent, container: HTMLElement | null) => boolean;
	/** 清理失效选中（变更集变化后调用；移出不在 valid 内的 rel 与失效焦点） */
	prune: (valid: ReadonlySet<string>) => void;
	/** 清空选择 */
	clear: () => void;
}

/** SCM 多选 + 键盘导览 hook */
export function useScmSelection(): ScmSelectionApi {
	// 选中集合（不可变更新触发重渲）
	const [selectedRels, setSelectedRels] = useState<ReadonlySet<string>>(() => new Set<string>());
	// 焦点行（roving focus）
	const [focusRel, setFocusRel] = useState<string | null>(null);
	// Shift 范围锚点
	const anchorRef = useRef<string | null>(null);

	/** 清空选择与焦点 */
	const clear = useCallback(() => {
		setSelectedRels(new Set());
		setFocusRel(null);
		anchorRef.current = null;
	}, []);

	/** 行点击分流：Shift 范围、Ctrl 切换、普通单选 */
	const onRowClick = useCallback((rel: string, e: ReactMouseEvent, container: HTMLElement | null) => {
		if (e.shiftKey && anchorRef.current) {
			const rels = visibleRels(container);
			const range = rangeSelect(rels, anchorRef.current, rel);
			if (range.length > 0) {
				setSelectedRels(new Set(range));
				setFocusRel(rel);
				return;
			}
		}
		if (e.ctrlKey || e.metaKey) {
			anchorRef.current = rel;
			setSelectedRels((prev) => toggleSelected(prev, rel));
			setFocusRel(rel);
			return;
		}
		anchorRef.current = rel;
		setSelectedRels(new Set([rel]));
		setFocusRel(rel);
	}, []);

	/** 清理失效选中（变更集变化后调用） */
	const prune = useCallback((valid: ReadonlySet<string>) => {
		setSelectedRels((prev) => {
			let changed = false;
			const next = new Set<string>();
			for (const rel of prev) {
				if (valid.has(rel)) {
					next.add(rel);
				} else {
					changed = true;
				}
			}
			return changed ? next : prev;
		});
		setFocusRel((cur) => (cur && !valid.has(cur) ? null : cur));
	}, []);

	/** 键盘导览：↑↓ 移动焦点、Escape 清空（输入控件内不拦截） */
	const onKeyDown = useCallback(
		(e: ReactKeyboardEvent, container: HTMLElement | null): boolean => {
			// info 提交框/分支输入等控件内按键不外溢为列表导览
			if ((e.target as HTMLElement).closest('input, textarea, [contenteditable="true"]')) {
				return false;
			}
			// info 仅处理导览键，其余按键不做无谓 DOM 查询
			if (e.key !== 'Escape' && e.key !== 'ArrowDown' && e.key !== 'ArrowUp') {
				return false;
			}
			if (e.key === 'Escape') {
				clear();
				return true;
			}
			const rels = visibleRels(container);
			if (rels.length === 0) {
				return false;
			}
			const nextRel = moveFocus(rels, focusRel, e.key === 'ArrowDown' ? 1 : -1);
			if (!nextRel) {
				return false;
			}
			setFocusRel(nextRel);
			if (e.shiftKey) {
				setSelectedRels(new Set(rangeSelect(rels, anchorRef.current ?? nextRel, nextRel)));
			} else {
				anchorRef.current = nextRel;
				setSelectedRels(new Set([nextRel]));
			}
			container?.querySelector<HTMLElement>(`.ref-scm-row[data-rel="${CSS.escape(nextRel)}"]`)?.focus();
			return true;
		},
		[clear, focusRel],
	);

	/** 行是否选中 */
	const isSelected = useCallback((rel: string) => selectedRels.has(rel), [selectedRels]);

	// 稳定引用：避免多选区对象每渲染变化导致下行 memo 失效
	return useMemo<ScmSelectionApi>(
		() => ({ selectedRels, focusRel, isSelected, onRowClick, onKeyDown, prune, clear }),
		[selectedRels, focusRel, isSelected, onRowClick, onKeyDown, prune, clear],
	);
}
