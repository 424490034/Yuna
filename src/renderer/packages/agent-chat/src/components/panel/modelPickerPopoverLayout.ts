// info 模型浮层定位计算：与渲染解耦，便于单测与容器边界兜底

// info 浮层宽度、视口边距与高度约束（沿用 yuna 模型选择器视觉口径）
const PANEL_WIDTH = 276;
const PANEL_MIN_WIDTH = 220;
const PANEL_MIN_HEIGHT = 120;
const PANEL_MAX_HEIGHT = 360;
const PANEL_MIN_VIEWPORT_HEIGHT = 80;
const PANEL_MIN_VIEWPORT_WIDTH = 120;
const VIEWPORT_MARGIN = 8;
const ANCHOR_GAP = 6;

// info 浮层可用的可视矩形（视口与所有裁切祖先的交集）
export interface PopoverBounds {
  // info 上边界
  top: number;
  // info 下边界
  bottom: number;
  // info 左边界
  left: number;
  // info 右边界
  right: number;
}

// info 浮层相对可用矩形的布局结果
export interface ModelPickerPanelLayout {
  // info 左边界
  left: number;
  // info 浮层宽度
  width: number;
  // info 位于锚点下方或上方
  placement: 'below' | 'above';
  // info 下方布局的顶坐标
  top: number | null;
  // info 上方布局的底坐标
  bottom: number | null;
  // info 可用最大高度
  maxHeight: number;
}

// info 判断溢出值是否形成裁切
function isClippingOverflow(value: string): boolean {
  return value !== 'visible';
}

// info 从锚点向上解析所有裁切祖先，并与视口求交集，得到浮层真实可见区域
export function resolvePopoverBounds(anchor: HTMLElement): PopoverBounds {
  const viewportWidth = window.innerWidth || document.documentElement.clientWidth;
  const viewportHeight = window.innerHeight || document.documentElement.clientHeight;
  let top = 0;
  let bottom = viewportHeight;
  let left = 0;
  let right = viewportWidth;
  let node = anchor.parentElement;
  while (node && node !== document.body) {
    const style = window.getComputedStyle(node);
    if (
      isClippingOverflow(style.overflowY) ||
      isClippingOverflow(style.overflowX)
    ) {
      const rect = node.getBoundingClientRect();
      top = Math.max(top, rect.top);
      bottom = Math.min(bottom, rect.bottom);
      left = Math.max(left, rect.left);
      right = Math.min(right, rect.right);
    }
    node = node.parentElement;
  }
  // info 裁切祖先异常时回退整视口，保证浮层仍可渲染
  if (bottom <= top || right <= left) {
    return { top: 0, bottom: viewportHeight, left: 0, right: viewportWidth };
  }
  return { top, bottom, left, right };
}

// info 依据锚点矩形与可用区域计算浮层位置并收敛在可见范围内
export function computeModelPickerPanelLayout(
  anchor: HTMLElement,
  bounds?: PopoverBounds
): ModelPickerPanelLayout {
  const rect = anchor.getBoundingClientRect();
  const area = bounds ?? resolvePopoverBounds(anchor);
  const areaWidth = Math.max(area.right - area.left, PANEL_MIN_VIEWPORT_WIDTH);
  const areaHeight = Math.max(area.bottom - area.top, PANEL_MIN_VIEWPORT_HEIGHT);
  // info 宽度同时受可用区域约束，避免极小窗口/抽屉下浮层横向溢出
  const width = Math.max(
    PANEL_MIN_VIEWPORT_WIDTH,
    Math.min(PANEL_WIDTH, Math.max(PANEL_MIN_WIDTH, areaWidth - VIEWPORT_MARGIN * 2))
  );
  const maxLeft = Math.max(area.left + VIEWPORT_MARGIN, area.right - width - VIEWPORT_MARGIN);
  const left = Math.min(Math.max(area.left + VIEWPORT_MARGIN, rect.left), maxLeft);
  // info 上下空间按容器可见边界计算，而非整页视口（窗口可被桌面裁切/上移）
  const spaceBelow = Math.max(0, area.bottom - rect.bottom - ANCHOR_GAP - VIEWPORT_MARGIN);
  const spaceAbove = Math.max(0, rect.top - area.top - ANCHOR_GAP - VIEWPORT_MARGIN);
  const placement: 'below' | 'above' =
    spaceBelow >= PANEL_MIN_HEIGHT || spaceBelow >= spaceAbove ? 'below' : 'above';
  const available = placement === 'below' ? spaceBelow : spaceAbove;
  // info 高度上限不得突破可用区域，内容超出时由浮层内部滚动承载
  const maxHeight = Math.max(0, Math.min(PANEL_MAX_HEIGHT, available, areaHeight));
  return {
    left,
    width,
    placement,
    top: placement === 'below' ? rect.bottom + ANCHOR_GAP : null,
    bottom: placement === 'above' ? (window.innerHeight || document.documentElement.clientHeight) - rect.top + ANCHOR_GAP : null,
    maxHeight,
  };
}
