/**
 * SCM 资源树虚拟窗口计算。
 *
 * 变更行固定 22px 高，树顶部相对滚动容器的偏移由调用方实测传入；
 * 这里只做纯数学计算：给定视口位置与树偏移，返回应渲染的行区间和上下占位。
 * 小列表不虚拟化，保证既有行操作与可访问性测试行为不变。
 */

/** SCM 变更行固定高度（与样式 .ref-scmv-row / .ref-scmv-dir-row 保持一致） */
export const SCM_TREE_ROW_HEIGHT = 22;

/** 超过该行数才启用虚拟窗口 */
export const SCM_TREE_VIRTUALIZE_THRESHOLD = 120;

/** 视口外额外渲染的行数 */
export const SCM_TREE_OVERSCAN_ROWS = 12;

/** 首帧尚未拿到视口尺寸时渲染的初始行数 */
export const SCM_TREE_INITIAL_ROWS = 80;

/** 虚拟窗口输入 */
export interface ScmTreeVirtualWindowInput {
	/** 可见行总数 */
	itemCount: number;
	/** 滚动容器 scrollTop */
	viewportTop: number;
	/** 滚动容器可视高度 */
	viewportHeight: number;
	/** 树顶部相对滚动内容顶部的位置 */
	treeTop: number;
	/** 行高，默认 SCM_TREE_ROW_HEIGHT */
	rowHeight?: number;
	/** 视口外额外渲染行数，默认 SCM_TREE_OVERSCAN_ROWS */
	overscan?: number;
	/** 启用虚拟化的最少行数，默认 SCM_TREE_VIRTUALIZE_THRESHOLD */
	threshold?: number;
}

/** 虚拟窗口结果 */
export interface ScmTreeVirtualWindow {
	/** 首行索引（含） */
	start: number;
	/** 结束行索引（不含） */
	end: number;
	/** 是否启用了虚拟化 */
	virtualized: boolean;
	/** 顶部占位高度（px） */
	topSpacer: number;
	/** 底部占位高度（px） */
	bottomSpacer: number;
}

/** 构造全量窗口（不虚拟化） */
function fullWindow(itemCount: number): ScmTreeVirtualWindow {
	return { start: 0, end: itemCount, virtualized: false, topSpacer: 0, bottomSpacer: 0 };
}

/**
 * 计算 SCM 树应渲染的行窗口。
 * @param input 行数、视口与树偏移
 * @returns 渲染区间与上下占位；小列表或视口为 0 时返回全量
 */
export function computeScmTreeVirtualWindow(
	input: ScmTreeVirtualWindowInput,
): ScmTreeVirtualWindow {
	const {
		itemCount,
		viewportTop,
		viewportHeight,
		treeTop,
		rowHeight = SCM_TREE_ROW_HEIGHT,
		overscan = SCM_TREE_OVERSCAN_ROWS,
		threshold = SCM_TREE_VIRTUALIZE_THRESHOLD,
	} = input;
	const total = Math.max(0, Math.floor(itemCount));
	// info 小列表或容器的视口高度尚未测量（如测试环境）时不启用，避免出现空白列表
	if (total <= threshold || viewportHeight <= 0) {
		return fullWindow(total);
	}
	const localTop = viewportTop - treeTop;
	const rawStart = Math.floor(localTop / rowHeight) - overscan;
	const rawEnd = Math.ceil((localTop + viewportHeight) / rowHeight) + overscan;
	const start = Math.max(0, Math.min(total, rawStart));
	const end = Math.max(start, Math.min(total, rawEnd));
	return {
		start,
		end,
		virtualized: true,
		topSpacer: start * rowHeight,
		bottomSpacer: (total - end) * rowHeight,
	};
}

/**
 * 首帧窗口：没有视口尺寸时先只渲染有限行，避免第一次 render 就挂载全量 DOM。
 * @param itemCount 可见行总数
 * @returns 首帧窗口
 */
export function createInitialScmTreeVirtualWindow(
	itemCount: number,
): ScmTreeVirtualWindow {
	const total = Math.max(0, Math.floor(itemCount));
	if (total <= SCM_TREE_VIRTUALIZE_THRESHOLD) {
		return fullWindow(total);
	}
	const end = Math.min(total, SCM_TREE_INITIAL_ROWS);
	return {
		start: 0,
		end,
		virtualized: true,
		topSpacer: 0,
		bottomSpacer: (total - end) * SCM_TREE_ROW_HEIGHT,
	};
}
