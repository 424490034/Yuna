/**
 * editorLayoutHeal：编辑器布局自愈（纯工具，便于单测）。
 * 编辑器创建期容器可能不可见（display:none 或窗口隐藏），Monaco 会把尺寸钳制为最小 5×5；
 * 隐藏窗口内 ResizeObserver 回调不投递、automaticLayout 失效，需以「多时点定时重排 +
 * 窗口可见/聚焦事件」显式调用 layout() 恢复尺寸（容器 rect 在隐藏时仍可测量）。
 */

/** 重排触发时点（ms）：覆盖 React 提交与容器由隐藏转可见的时序差 */
export const EDITOR_LAYOUT_HEAL_DELAYS_MS = [0, 120, 500] as const;

/** 在多个时点调度一次布局自愈，返回定时器句柄（调用方负责清理） */
export function scheduleEditorLayoutHeal(heal: () => void): number[] {
	return EDITOR_LAYOUT_HEAL_DELAYS_MS.map((delay) => window.setTimeout(heal, delay));
}

/** 绑定窗口可见/聚焦时的布局自愈监听，返回解绑函数 */
export function bindEditorLayoutHealOnVisible(heal: () => void): () => void {
	const onVisibility = (): void => {
		if (document.visibilityState === 'visible') {
			heal();
		}
	};
	document.addEventListener('visibilitychange', onVisibility);
	window.addEventListener('focus', heal);
	return () => {
		document.removeEventListener('visibilitychange', onVisibility);
		window.removeEventListener('focus', heal);
	};
}
