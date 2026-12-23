/**
 * filePreviewRangeScroll — 大文本按需续读的滚动判定（纯计算，无 DOM 依赖）。
 */

/** 触发续读前距底部的容差像素（预留提前加载，避免用户看到空白） */
export const PREVIEW_RANGE_SCROLL_THRESHOLD = 160;

/** 滚动容器几何摘要（便于在不依赖真实 DOM 的场景复用同一判定） */
export interface ScrollGeometry {
	scrollTop: number;
	clientHeight: number;
	scrollHeight: number;
}

/**
 * 判断滚动容器是否接近底部（用于触发下一段字节区间读取）。
 * @param geometry 容器滚动几何
 * @param threshold 距底部容差像素
 * @returns 是否已接近底部
 */
export function isNearScrollBottom(
	geometry: ScrollGeometry,
	threshold: number = PREVIEW_RANGE_SCROLL_THRESHOLD
): boolean {
	return geometry.scrollTop + geometry.clientHeight >= geometry.scrollHeight - threshold;
}
