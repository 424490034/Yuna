/**
 * editorGroupDragZones：编辑器组拖拽落点命中矩阵（纯函数）。
 * center 门槛：编辑器拖拽 10% / 组拖拽偏好方向 30%（组拖拽更易触发拆分）；
 * split 分界 1/3 处；overlay 视觉区块与 split 方向同口径（四方向半区 + center 全区）。
 */

/** overlay 命中区块（center=整组移动/并入组） */
export type GroupDropRegion = 'up' | 'down' | 'left' | 'right' | 'center';

/** 拆分方向（与 grid GroupDirection 同语义） */
export type GroupSplitDirection = 'up' | 'down' | 'left' | 'right';

/** 命中结果：overlay 区块 + 拆分方向（center 时为 null） */
export interface GroupDropRegionResult {
	/** overlay 渲染区块 */
	region: GroupDropRegion;
	/** 拆分方向（center=null；投放侧按此新建组或并入） */
	splitDirection: GroupSplitDirection | null;
}

/** 命中点坐标（相对组容器左上） */
export interface GroupDragPoint {
	x: number;
	y: number;
}

/** 组容器尺寸（像素） */
export interface GroupDragRect {
	width: number;
	height: number;
}

/** 编辑器拖拽 center 区宽度比例 */
export const GROUP_EDGE_WIDTH_FACTOR = 0.1;
/** 组拖拽正交方向 center 区高度比例 */
export const GROUP_EDGE_HEIGHT_FACTOR = 0.1;
/** split 分界宽度比例（1/3 处左右分界） */
export const SPLIT_WIDTH_THRESHOLD_FACTOR = 1 / 3;
/** split 分界高度比例（1/3 处上下分界） */
export const SPLIT_HEIGHT_THRESHOLD_FACTOR = 1 / 3;

/**
 * 计算组拖拽落点命中区块：
 * - 边缘 merge 区（10%；组拖拽时主方向放宽到 30%）内不出 split（center=并入）；
 * - merge 区外按 1/3 分界判 split 方向（偏好垂直拆分时左右命中区更宽）；
 * - enableSplitting=false 时恒 center（整组移动语义，拖组/设置关闭拆分）；
 * - toggleSplit 修饰键（Alt）反转拆分偏好方向；
 * - offsetY 为标题栏高度扣除（有 tabs 时投放区不含标签条）。
 */
export function computeGroupDropRegion(
	point: GroupDragPoint,
	rect: GroupDragRect,
	preferSplitVertically: boolean,
	enableSplitting: boolean,
	isDraggingGroup: boolean,
	toggleSplit = false,
	offsetY = 0
): GroupDropRegionResult {
	// 禁用拆分：恒 center（整组并入/移动）
	if (!enableSplitting) {
		return { region: 'center', splitDirection: null };
	}
	// Alt 修饰键反转拆分偏好方向（splitOnDragAndDrop 临时互换）
	const preferVertical = toggleSplit ? !preferSplitVertically : preferSplitVertically;

	// 命中判定域高度：扣除标题栏（有 tabs 时 overlay 覆盖内容区，不含标签条）
	const controlHeight = rect.height - offsetY;
	// center 排除区：组拖拽时偏好方向一侧放宽到 30%（并入更易触发），编辑器拖拽恒 10%
	const edgeWidthFactor = isDraggingGroup && preferVertical ? 0.3 : GROUP_EDGE_WIDTH_FACTOR;
	const edgeHeightFactor = isDraggingGroup && !preferVertical ? 0.3 : GROUP_EDGE_HEIGHT_FACTOR;
	const edgeWidth = rect.width * edgeWidthFactor;
	const edgeHeight = controlHeight * edgeHeightFactor;

	// split 分界阈值（1/3 处）
	const splitWidth = rect.width * SPLIT_WIDTH_THRESHOLD_FACTOR;
	const splitHeight = controlHeight * SPLIT_HEIGHT_THRESHOLD_FACTOR;

	// 官方命中语义：横纵同时在排除区外才判 center（并入组），
	// 任一方向触及排除区即按 1/3 分界判 split（排除区仅是 center 的门槛，不阻断 split 判定）
	const inHorizontalBand = point.x > edgeWidth && point.x < rect.width - edgeWidth;
	const inVerticalBand = point.y > edgeHeight && point.y < controlHeight - edgeHeight;
	if (inHorizontalBand && inVerticalBand) {
		return { region: 'center', splitDirection: null };
	}

	// 偏好垂直拆分：左右命中区更宽（1/3 分界）；其余按上下半判
	let splitDirection: GroupSplitDirection;
	if (preferVertical) {
		if (point.x < splitWidth) {
			splitDirection = 'left';
		} else if (point.x > splitWidth * 2) {
			splitDirection = 'right';
		} else if (point.y < controlHeight / 2) {
			splitDirection = 'up';
		} else {
			splitDirection = 'down';
		}
	} else {
		if (point.y < splitHeight) {
			splitDirection = 'up';
		} else if (point.y > splitHeight * 2) {
			splitDirection = 'down';
		} else if (point.x < rect.width / 2) {
			splitDirection = 'left';
		} else {
			splitDirection = 'right';
		}
	}

	return { region: splitDirection, splitDirection };
}
