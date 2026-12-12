/**
 * threadActivityCore — 线程活动态（压缩进行中 / 自动重试进行中）的进程内登记。
 *
 * 协作共享与状态展示需要宿主线程的实时活动；本模块作为与聊天/协作解耦的中立来源，
 * 由聊天事件与压缩生命周期写入，协作侧只读。
 */

/** 线程活动快照 */
export interface ThreadActivitySnapshot {
	/** 是否正在压缩上下文 */
	isCompacting: boolean;
	/** 是否处于自动重试进行态 */
	isRetrying: boolean;
}

/** 每个线程进行中的压缩计数（支持并发/嵌套） */
const compactionCounts = new Map<string, number>();

/** 自动重试进行中的线程集合 */
const retryingThreads = new Set<string>();

/** 活动变化监听器 */
const listeners = new Set<(threadId: string) => void>();

/** 通知监听器；单个监听器异常不影响登记流程 */
function notifyActivity(threadId: string): void {
	for (const listener of listeners) {
		try {
			listener(threadId);
		} catch {
			// info 监听器异常隔离：活动登记属于旁路状态，不得中断主流程
		}
	}
}

/**
 * 开始一次压缩活动，返回结束后释放的回调（幂等）。
 * @param threadId 线程 id
 * @returns 结束回调
 */
export function beginCompactionActivity(threadId: string): () => void {
	if (!threadId) {
		return () => undefined;
	}
	const previous = compactionCounts.get(threadId) ?? 0;
	compactionCounts.set(threadId, previous + 1);
	if (previous === 0) {
		notifyActivity(threadId);
	}
	let released = false;
	return () => {
		if (released) {
			return;
		}
		released = true;
		const current = compactionCounts.get(threadId) ?? 0;
		if (current <= 1) {
			compactionCounts.delete(threadId);
			notifyActivity(threadId);
			return;
		}
		compactionCounts.set(threadId, current - 1);
	};
}

/**
 * 写入线程自动重试进行态（仅在变化时通知）。
 * @param threadId 线程 id
 * @param retrying 是否重试中
 */
export function setThreadRetrying(threadId: string, retrying: boolean): void {
	if (!threadId) {
		return;
	}
	const active = retryingThreads.has(threadId);
	if (active === retrying) {
		return;
	}
	if (retrying) {
		retryingThreads.add(threadId);
	} else {
		retryingThreads.delete(threadId);
	}
	notifyActivity(threadId);
}

/**
 * 读取线程活动快照。
 * @param threadId 线程 id
 * @returns 活动快照
 */
export function readThreadActivity(threadId: string): ThreadActivitySnapshot {
	return {
		isCompacting: (compactionCounts.get(threadId) ?? 0) > 0,
		isRetrying: retryingThreads.has(threadId),
	};
}

/**
 * 订阅线程活动变化。
 * @param listener 变化回调（参数为线程 id）
 * @returns 取消订阅函数
 */
export function onThreadActivityChange(listener: (threadId: string) => void): () => void {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

/**
 * 清理线程活动状态（线程结束/删除时调用，避免残留）。
 * @param threadId 线程 id
 */
export function clearThreadActivity(threadId: string): void {
	const hadCompaction = compactionCounts.delete(threadId);
	const hadRetry = retryingThreads.delete(threadId);
	if (hadCompaction || hadRetry) {
		notifyActivity(threadId);
	}
}

/**
 * 从聊天事件载荷更新活动态：`auto_retry.retrying` 置真，结束/清除事件落回假。
 * @param payload 聊天事件载荷
 */
export function observeChatActivity(payload: unknown): void {
	if (!payload || typeof payload !== 'object') {
		return;
	}
	const record = payload as Record<string, unknown>;
	const threadId = typeof record.threadId === 'string' ? record.threadId : '';
	if (!threadId) {
		return;
	}
	const type = record.type;
	if (type === 'auto_retry') {
		const status = record.status;
		if (status === 'retrying') {
			setThreadRetrying(threadId, true);
			return;
		}
		// info 其余状态（cleared/失败/终止）均视为重试进行态已结算
		if (typeof status === 'string') {
			setThreadRetrying(threadId, false);
		}
		return;
	}
	if (type === 'done' || type === 'error') {
		setThreadRetrying(threadId, false);
	}
}
