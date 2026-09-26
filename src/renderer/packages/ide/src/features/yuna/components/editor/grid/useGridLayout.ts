/**
 * useGridLayout：Grid 纯算法的 React 状态化封装。
 * 持有视图树根与最大化状态，全部操作 useCallback 包裹（引用稳定，供视图层依赖）。
 */

import { useCallback, useState } from 'react';
import {
	addView as gridAddView,
	createGrid,
	distributeAll as gridDistributeAll,
	moveView as gridMoveView,
	removeView as gridRemoveView,
	resizeChildren as gridResizeChildren,
	findLeafPath,
	type GridBranch,
	type GroupDirection,
	type Sizing,
} from './gridModel';

/** useGridLayout 返回的操作集合（供 GridView/EditorPartGrid/useEditorGroups 消费） */
export interface UseGridLayoutApi {
	/** 视图树根 */
	root: GridBranch;
	/** 最大化叶 id（null=未最大化） */
	maximizedId: string | null;
	/** 在参考叶旁按方向插入新叶 */
	addView: (referenceId: string, direction: GroupDirection, newId: string, sizing?: Sizing) => void;
	/** 移除叶（最后一个叶保留为空根） */
	removeView: (id: string) => void;
	/** 移动叶到参考叶旁 */
	moveView: (id: string, referenceId: string, direction: GroupDirection) => void;
	/** 调整 branch 内相邻子树份额（contentPx=分支内容像素，供最小尺寸钳制） */
	resizeChildren: (branchPath: number[], index: number, deltaRatio: number, contentPx?: number) => void;
	/** 切换最大化叶（同叶二次调用取消；不同叶直接替换） */
	toggleMaximize: (id: string) => void;
	/** 递归均分全部份额 */
	distributeAll: () => void;
	/** 整树替换（布局恢复/预设；null 回落单叶初始根） */
	replaceRoot: (next: GridBranch | null) => void;
	/** 前序遍历全部叶 id */
	getAllLeafIds: () => string[];
}

/** Grid 布局 hook：视图树状态化（增删移 + 受控尺寸 + 最大化） */
export function useGridLayout(initialLeafId: string): UseGridLayoutApi {
	const [root, setRoot] = useState<GridBranch>(() => createGrid(initialLeafId));
	const [maximizedId, setMaximizedId] = useState<string | null>(null);

	/** 在参考叶旁按方向插入新叶 */
	const addView = useCallback(
		(referenceId: string, direction: GroupDirection, newId: string, sizing?: Sizing) => {
			setRoot((prev) => gridAddView(prev, referenceId, direction, newId, sizing));
		},
		[]
	);

	/** 移除叶；gridModel 返回 null（最后一个叶）时保留同 id 空根 */
	const removeView = useCallback((id: string) => {
		setRoot((prev) => {
			const next = gridRemoveView(prev, id);
			return next ?? createGrid(id);
		});
	}, []);

	/** 移动叶到参考叶旁（跨树操作失败时保持原状） */
	const moveView = useCallback((id: string, referenceId: string, direction: GroupDirection) => {
		setRoot((prev) => gridMoveView(prev, id, referenceId, direction) ?? prev);
	}, []);

	/** 调整 branch 内相邻子树份额（增量应用，contentPx 供最小尺寸钳制） */
	const resizeChildren = useCallback(
		(branchPath: number[], index: number, deltaRatio: number, contentPx?: number) => {
			setRoot((prev) => gridResizeChildren(prev, branchPath, index, deltaRatio, contentPx));
		},
		[]
	);

	/** 切换最大化叶（同叶取消，异叶替换） */
	const toggleMaximize = useCallback((id: string) => {
		setMaximizedId((prev) => (prev === id ? null : id));
	}, []);

	/** 递归均分全部份额 */
	const distributeAllFn = useCallback(() => {
		setRoot((prev) => gridDistributeAll(prev));
	}, []);

	/** 整树替换；null 回落单叶初始根 */
	const replaceRoot = useCallback(
		(next: GridBranch | null) => {
			setRoot(next ?? createGrid(initialLeafId));
		},
		[initialLeafId]
	);

	/** 前序遍历全部叶 id */
	const getAllLeafIds = useCallback((): string[] => {
		const out: string[] = [];
		const walk = (n: GridBranch): void => {
			for (const c of n.children) {
				if (c.type === 'leaf') out.push(c.id);
				else walk(c);
			}
		};
		walk(root);
		return out;
	}, [root]);

	return {
		root,
		maximizedId,
		addView,
		removeView,
		moveView,
		resizeChildren,
		toggleMaximize,
		distributeAll: distributeAllFn,
		replaceRoot,
		getAllLeafIds,
	};
}

/** 供外部按叶 id 求路径（拖拽定位/聚焦用） */
export { findLeafPath };
