/**
 * 长会话消息窗口预算：在贴底跟随期间回收顶部多余的历史行，
 * 限制同时挂载的 DOM 行数与内容高度。与向上懒加载共用同一份行高缓存。
 */

/** 贴底时最多挂载的历史消息行数（不含 live 尾部/团队卡等附加行） */
export const CHAT_WINDOW_MAX_MOUNTED_ROWS = 120;
/** 贴底时保留的内容高度上限：视口高度的倍数 */
export const CHAT_WINDOW_MAX_CONTENT_VIEWPORT_MULT = 5;
/** 贴底时保留的内容高度上限：额外固定缓冲 */
export const CHAT_WINDOW_MAX_CONTENT_EXTRA_PX = 800;
/** 回收门槛倍数：当前内容明显超出上限才回收，避免与向上懒加载互相拉扯 */
const CHAT_WINDOW_TRIM_HYSTERESIS_MULT = 1.5;

export type ChatWindowTrimParams = {
	/** 当前切片起点（消息下标） */
	startIndex: number;
	/** 消息总数 */
	length: number;
	/** 消息视口高度（px） */
	viewportHeight: number;
	/** 行高读取：优先已测量高度，缺失时返回估算值 */
	getRowHeight: (index: number) => number;
	/** 行间距（px） */
	gapPx: number;
	/** 当前轨道真实内容高度（px）：不足回收门槛时不做回收 */
	renderedContentPx: number;
	/** 保留内容的最低保底高度（px）：低于向上扩片预算会与扩片互相拉扯，默认不启用 */
	minKeptContentPx?: number;
};

/** 计算贴底时保留的内容高度上限（px） */
export function resolveChatWindowMaxContentPx(viewportHeight: number): number {
	return (
		Math.max(0, viewportHeight) * CHAT_WINDOW_MAX_CONTENT_VIEWPORT_MULT +
		CHAT_WINDOW_MAX_CONTENT_EXTRA_PX
	);
}

/**
 * 计算贴底时可回收的新窗口起点：从末尾向前累计行高，
 * 直到超出「最大挂载行数」或「最大内容高度」为止。
 * 只回收不回退（返回值不小于当前起点），且末尾至少保留一行。
 */
export function resolveTrimmedWindowStart(params: ChatWindowTrimParams): number {
	const { startIndex, length, viewportHeight, getRowHeight, gapPx, renderedContentPx } = params;
	const minKeptContentPx = Math.max(0, params.minKeptContentPx ?? 0);
	if (length <= 0) {
		return 0;
	}
	const maxContentPx = resolveChatWindowMaxContentPx(viewportHeight);
	// info 内容未明显超出上限：保持现状，避免与向上懒加载来回增减
	if (renderedContentPx <= maxContentPx * CHAT_WINDOW_TRIM_HYSTERESIS_MULT) {
		return startIndex;
	}
	let usedPx = 0;
	let keptRows = 0;
	let nextStart = length;
	for (let i = length - 1; i >= 0; i--) {
		const rowPx = Math.max(0, getRowHeight(i));
		const withGapPx = keptRows === 0 ? rowPx : rowPx + Math.max(0, gapPx);
		// info 末尾第一行始终保留（即使单行已超出预算）
		// info 行数上限是硬性 DOM 约束；内容超出上限的回收须先满足保底高度，避免裁剪后触发向上扩片
		if (keptRows + 1 > CHAT_WINDOW_MAX_MOUNTED_ROWS) {
			break;
		}
		if (usedPx + withGapPx > maxContentPx && usedPx >= minKeptContentPx && keptRows > 0) {
			break;
		}
		usedPx += withGapPx;
		keptRows += 1;
		nextStart = i;
	}
	return Math.max(startIndex, nextStart);
}

export type ChatRowLazyVisibilityParams = {
	/** 是否处于当前吸顶的用户行：吸顶需要真实绘制，禁止惰性布局 */
	isStickyRow: boolean;
};

/**
 * 历史行正文是否启用 content-visibility 惰性布局。
 * 吸顶用户行必须保持真实绘制；其余行由浏览器按视口距离自动决定是否渲染。
 */
export function shouldUseLazyRowVisibility(params: ChatRowLazyVisibilityParams): boolean {
	return !params.isStickyRow;
}
