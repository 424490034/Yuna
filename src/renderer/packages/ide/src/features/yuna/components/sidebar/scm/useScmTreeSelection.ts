/**
 * 资源树选择适配：把组级多选状态映射为 ScmResourceTree 的选择上下文。
 *
 * useScmSelection 以旧行类名读取可见顺序，且未暴露焦点设置器，
 * 因此适配层用虚拟容器转发到新行类名，并单独维护树焦点（目录行也能参与导览）。
 */

import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type RefObject } from 'react';
import { useScmSelection } from '../../../hooks/useScmSelection';
import type { ScmResourceTreeSelection } from './ScmResourceTree';

/** 无修饰键事件（虚拟选择调用用） */
const PLAIN_EVENT = { shiftKey: false, ctrlKey: false, metaKey: false } as unknown as ReactMouseEvent;

/** Shift 范围事件 */
const SHIFT_EVENT = { ...PLAIN_EVENT, shiftKey: true } as unknown as ReactMouseEvent;

/** Ctrl 切换事件 */
const CTRL_EVENT = { ...PLAIN_EVENT, ctrlKey: true } as unknown as ReactMouseEvent;

/** 以新行类名代理旧选择容器的可见顺序查询 */
function createLiveContainer(ref: RefObject<HTMLElement | null>): HTMLElement {
	return {
		querySelectorAll: (selector: string) =>
			ref.current?.querySelectorAll(selector.replace(/ref-scm-row/g, 'ref-scmv-row')) ?? [],
	} as unknown as HTMLElement;
}

/** 以全量路径构造虚拟容器（全选范围计算用） */
function createRelContainer(rels: readonly string[]): HTMLElement {
	const rows = rels.map((rel) => ({ dataset: { rel } }));
	return {
		querySelectorAll: () => rows,
	} as unknown as HTMLElement;
}

/** 树选择适配入参 */
export interface ScmTreeSelectionParams {
	/** 仓库内全部变更路径（按分组顺序） */
	allRels: readonly string[];
	/** 组容器引用（可见行顺序来源） */
	containerRef: RefObject<HTMLElement | null>;
}

/** 树选择上下文（含失效选中清理） */
export interface ScmTreeSelection extends ScmResourceTreeSelection {
	/** 清理已移出变更集的选中与焦点 */
	prune(valid: ReadonlySet<string>): void;
}

/** 自动定位信号：定位目标变化时计数，保证重复路径也能再次触发 */
export function useScmRevealToken(revealRel: string | undefined): number {
	const [tick, setTick] = useState(0);
	// 上一次定位目标（变化才递增）
	const prevRef = useRef(revealRel);
	useEffect(() => {
		if (prevRef.current === revealRel) {
			return;
		}
		prevRef.current = revealRel;
		setTick((value) => value + 1);
	}, [revealRel]);
	return tick;
}

/** 资源树选择适配 hook */
export function useScmTreeSelection({ allRels, containerRef }: ScmTreeSelectionParams): ScmTreeSelection {
	const base = useScmSelection();
	const { onRowClick: baseRowClick, clear: baseClear, prune: basePrune, selectedRels } = base;
	// 树焦点（支持目录行；与选中集合分开维护）
	const [focusRel, setFocusRel] = useState<string | null>(null);
	// Shift 键盘范围选择标记（onRangeSelect 后由 onMoveFocus 消费）
	const pendingRangeRef = useRef(false);
	// 全量路径集合（过滤目录行）
	const relSet = useMemo(() => new Set(allRels), [allRels]);
	// 实时可见行容器（跟随折叠态）
	const liveContainer = useMemo(() => createLiveContainer(containerRef), [containerRef]);
	// 全量行容器（全选与跨组范围）
	const relContainer = useMemo(() => createRelContainer(allRels), [allRels]);

	/** 行点击：委托基础选择并同步焦点 */
	const onRowClick = useCallback(
		(rel: string, event: ReactMouseEvent) => {
			pendingRangeRef.current = false;
			baseRowClick(rel, event, liveContainer);
			setFocusRel(rel);
		},
		[baseRowClick, liveContainer],
	);

	/** 键盘移动焦点：普通移动同步单选，范围移动只更新焦点 */
	const onMoveFocus = useCallback(
		(rel: string | null) => {
			if (!rel) {
				setFocusRel(null);
				return;
			}
			if (pendingRangeRef.current) {
				pendingRangeRef.current = false;
				setFocusRel(rel);
				return;
			}
			// 目录行只移动焦点，不写入选中集合
			if (!relSet.has(rel)) {
				setFocusRel(rel);
				return;
			}
			baseRowClick(rel, PLAIN_EVENT, liveContainer);
			setFocusRel(rel);
		},
		[baseRowClick, liveContainer, relSet],
	);

	/** Shift 范围选择：委托基础范围逻辑后由焦点移动消费标记 */
	const onRangeSelect = useCallback(
		(rel: string) => {
			pendingRangeRef.current = true;
			if (!relSet.has(rel)) {
				return;
			}
			baseRowClick(rel, SHIFT_EVENT, liveContainer);
		},
		[baseRowClick, liveContainer, relSet],
	);

	/** Ctrl+Space 切换焦点行选中态 */
	const onToggleFocus = useCallback(
		(rel: string) => {
			if (!relSet.has(rel)) {
				setFocusRel(rel);
				return;
			}
			baseRowClick(rel, CTRL_EVENT, liveContainer);
			setFocusRel(rel);
		},
		[baseRowClick, liveContainer, relSet],
	);

	/** 全选：以首尾锚点范围覆盖全量路径 */
	const onSelectAll = useCallback(() => {
		if (allRels.length === 0) {
			return;
		}
		baseClear();
		baseRowClick(allRels[0]!, PLAIN_EVENT, relContainer);
		baseRowClick(allRels[allRels.length - 1]!, SHIFT_EVENT, relContainer);
		setFocusRel(allRels[0]!);
	}, [allRels, baseClear, baseRowClick, relContainer]);

	/** 清空选择与焦点 */
	const onClear = useCallback(() => {
		baseClear();
		setFocusRel(null);
	}, [baseClear]);

	/** 清理失效选中与焦点 */
	const prune = useCallback(
		(valid: ReadonlySet<string>) => {
			basePrune(valid);
			setFocusRel((cur) => (cur && !valid.has(cur) ? null : cur));
		},
		[basePrune],
	);

	return useMemo(
		() => ({
			selected: selectedRels,
			focusRel,
			onRowClick,
			onMoveFocus,
			onSelectAll,
			onClear,
			onRangeSelect,
			onToggleFocus,
			prune,
		}),
		[selectedRels, focusRel, onRowClick, onMoveFocus, onSelectAll, onClear, onRangeSelect, onToggleFocus, prune],
	);
}
