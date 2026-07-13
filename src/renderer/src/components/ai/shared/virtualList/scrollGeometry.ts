/** 滚动几何元素的最小字段集合 */
interface ScrollGeometryElement {
  clientHeight: number;
  scrollHeight: number;
  scrollTop: number;
}

/** 将底部内边距归一化为非负数 */
function normalizeInset(bottomInset: number): number {
  return Math.max(0, bottomInset);
}

/** 仅包含尺寸字段的滚动元素类型 */
type ScrollSizeElement = Pick<ScrollGeometryElement, 'clientHeight' | 'scrollHeight'>;

/**
 * 计算有效滚动尺寸:取视口高度与(滚动高度减去底部内边距)中的较大值
 * 当内容不足以填满视口时,以视口高度为下限
 */
export function getEffectiveScrollSize(element: ScrollSizeElement, bottomInset = 0): number {
  return Math.max(element.clientHeight, element.scrollHeight - normalizeInset(bottomInset));
}

/**
 * 计算真实底部偏移量:有效尺寸减去视口高度,且不低于 0
 * 即 scrollTop 达到此值时视为已滚动到底
 */
export function getRealBottom(element: ScrollSizeElement, bottomInset = 0): number {
  return Math.max(0, getEffectiveScrollSize(element, bottomInset) - element.clientHeight);
}

/**
 * 计算当前 scrollTop 距离真实底部的剩余距离
 * 正值表示尚未到底,0 表示已到底部,负值表示已越过(通常被浏览器钳制)
 */
export function getDistanceToBottom(element: ScrollGeometryElement, bottomInset = 0): number {
  return getRealBottom(element, bottomInset) - element.scrollTop;
}

/**
 * 判断当前是否距离底部超过一个视口高度
 * 用于决定是否显示"回到底部"按钮等 UI 元素
 * 视口尺寸非正时直接返回 false
 */
export function isMoreThanOneViewportFromBottom(element: ScrollGeometryElement, bottomInset = 0): boolean {
  // 视口高度
  const viewportSize = element.clientHeight;
  // 视口尺寸非正时无法判定,返回 false
  if (viewportSize <= 0) return false;
  // 距底部距离严格大于一个视口高度时返回 true
  return getDistanceToBottom(element, bottomInset) > viewportSize;
}
