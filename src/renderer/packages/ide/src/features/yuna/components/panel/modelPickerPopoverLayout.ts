// info 模型浮层定位计算：与渲染解耦，便于单测与视口边界兜底

// info 浮层宽度、视口边距与高度约束（沿用 yuna 模型选择器视觉口径）
const PANEL_WIDTH = 276;
const PANEL_MIN_WIDTH = 220;
const PANEL_MIN_HEIGHT = 120;
const PANEL_MAX_HEIGHT = 360;
const PANEL_MIN_VIEWPORT_HEIGHT = 80;
const PANEL_MIN_VIEWPORT_WIDTH = 120;
const VIEWPORT_MARGIN = 8;
const ANCHOR_GAP = 6;

// info 浮层相对视口的布局结果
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

// info 依据锚点矩形计算浮层位置并在视口内收敛
export function computeModelPickerPanelLayout(anchor: HTMLElement): ModelPickerPanelLayout {
	const rect = anchor.getBoundingClientRect();
	const viewportWidth = window.innerWidth || document.documentElement.clientWidth;
	const viewportHeight = window.innerHeight || document.documentElement.clientHeight;
	// info 宽度与高度同时受视口约束，避免极小窗口下浮层溢出
	const width = Math.max(
		PANEL_MIN_VIEWPORT_WIDTH,
		Math.min(PANEL_WIDTH, Math.max(PANEL_MIN_WIDTH, viewportWidth - VIEWPORT_MARGIN * 2))
	);
	const maxLeft = Math.max(VIEWPORT_MARGIN, viewportWidth - width - VIEWPORT_MARGIN);
	const left = Math.min(Math.max(VIEWPORT_MARGIN, rect.left), maxLeft);
	const spaceBelow = viewportHeight - rect.bottom - ANCHOR_GAP - VIEWPORT_MARGIN;
	const spaceAbove = rect.top - ANCHOR_GAP - VIEWPORT_MARGIN;
	const placement: 'below' | 'above' =
		spaceBelow >= PANEL_MIN_HEIGHT || spaceBelow >= spaceAbove ? 'below' : 'above';
	const available = placement === 'below' ? spaceBelow : spaceAbove;
	// info 视口上限兜底：窗口极小时也不能超过可视高度
	const viewportLimit = Math.max(
		PANEL_MIN_VIEWPORT_HEIGHT,
		viewportHeight - VIEWPORT_MARGIN * 2
	);
	return {
		left,
		width,
		placement,
		top: placement === 'below' ? rect.bottom + ANCHOR_GAP : null,
		bottom: placement === 'above' ? viewportHeight - rect.top + ANCHOR_GAP : null,
		maxHeight: Math.max(
			Math.min(PANEL_MIN_HEIGHT, viewportLimit),
			Math.min(PANEL_MAX_HEIGHT, available, viewportLimit)
		),
	};
}
