/**
 * 全局刷新代次：宿主重启或连接恢复时递增一次，
 * 所有轮询 Hook 观察到代次变化后立刻重拉，避免界面上残留指向旧实例的数据。
 */

/** 当前代次 */
let epoch = 0;

/** 代次订阅者 */
const listeners = new Set<() => void>();

/**
 * 递增代次并通知订阅者。
 */
export function bumpSuperAgentEpoch(): void {
	epoch += 1;
	for (const listener of Array.from(listeners)) {
		try {
			listener();
		} catch {
			// info 单个订阅者异常不影响其它页面刷新
		}
	}
}

/**
 * 读当前代次。
 * @returns 代次
 */
export function readSuperAgentEpoch(): number {
	return epoch;
}

/**
 * 订阅代次变化。
 * @param listener 变化回调
 * @returns 取消订阅函数
 */
export function subscribeSuperAgentEpoch(listener: () => void): () => void {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}
