/**
 * tabInsertEdge — tab 拖拽插入边判定纯函数。
 *
 * 语义：拖拽悬停某 tab 时按光标在 tab 前半/后半判定插入边（官方 getTabDragOverLocation
 * 的 <= width/2 判定），并给出「相邻竖线」的目标位置（drop-target-left/right）。
 */

/** 插入边（光标落在目标 tab 的前半/后半） */
export type TabInsertSide = 'left' | 'right';

/** 竖线指示目标（渲染层按此给相邻 tab 加 drop-target 类） */
export type TabInsertEdge =
	/** 首个 tab 之前（竖线在首 tab 左缘） */
	| 'before-first'
	/** 相邻两 tab 之间（目标 tab 左缘 = 前一 tab 右缘） */
	| 'between-left'
	/** 相邻两 tab 之间（目标 tab 右缘 = 后一 tab 右缘） */
	| 'between-right'
	/** 末个 tab 之后（竖线在末 tab 右缘） */
	| 'after-last'
	/** 无指示（空栏/越界） */
	| 'none';

/**
 * 判定光标相对目标 tab 的插入边：前半 left、后半 right。
 * 官方判定为 offsetX <= width/2 → left（中点归前半）。
 */
export function computeTabInsertEdge(
	clientX: number,
	tabRect: { left: number; width: number }
): TabInsertSide {
	const offsetX = clientX - tabRect.left;
	return offsetX <= tabRect.width / 2 ? 'left' : 'right';
}

/**
 * 由目标 tab 索引 + 插入边解析竖线指示位置。
 * 边界：首 tab 前半 → before-first；末 tab 后半 → after-last；其余为相邻位。
 */
export function resolveDropTargetEdge(
	tabIndex: number,
	tabCount: number,
	side: TabInsertSide
): TabInsertEdge {
	if (tabCount <= 0 || tabIndex < 0 || tabIndex >= tabCount) {
		return 'none';
	}
	const isFirst = tabIndex === 0;
	const isLast = tabIndex === tabCount - 1;
	if (side === 'left' && isFirst) {
		return 'before-first';
	}
	if (side === 'left') {
		return 'between-left';
	}
	if (isLast) {
		return 'after-last';
	}
	return 'between-right';
}

/**
 * 换算组内重排插入索引（reorderTabInGroup 的 toIndex 语义 = 移除自身后的目标槽位）。
 * side=left → 目标原位；side=right → 目标后一位。自身位于目标之前时索引随移除前移一格。
 */
export function computeTabInsertTargetIndex(
	tabIndex: number,
	side: TabInsertSide,
	draggedTabIndex: number
): number {
	const base = side === 'left' ? tabIndex : tabIndex + 1;
	return draggedTabIndex > -1 && draggedTabIndex < base ? base - 1 : base;
}
