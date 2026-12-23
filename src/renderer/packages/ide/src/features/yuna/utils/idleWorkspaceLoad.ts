/**
 * 空闲期执行工作区数据加载：支持 requestIdleCallback 时带超时调度，否则延时兜底。
 */
export function scheduleIdleWorkspaceLoad(fn: () => void): () => void {
	if (typeof window === 'undefined') {
		fn();
		return () => {};
	}
	if (typeof window.requestIdleCallback === 'function') {
		const id = window.requestIdleCallback(() => fn(), { timeout: 1500 });
		return () => window.cancelIdleCallback?.(id);
	}
	const id = window.setTimeout(fn, 120);
	return () => window.clearTimeout(id);
}
