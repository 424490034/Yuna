/**
 * autoRetryStatus — 自动重试进行态纯工具。
 * 仅负责倒计时剩余秒数计算，UI 文案与展示由状态行组件按 i18n 组装。
 */

/**
 * 计算距真实 deadline 的剩余秒数（向上取整）。
 * 无 deadline 返回 null（渲染层只显示次数/原因）；已过期返回 0。
 * @param deadlineEpochMs 预计恢复时间（epoch 毫秒；缺省=无倒计时）
 * @param nowMs 当前时间（epoch 毫秒）
 */
export function computeRetryRemainingSeconds(
	deadlineEpochMs: number | undefined,
	nowMs: number,
): number | null {
	if (deadlineEpochMs === undefined) {
		return null;
	}
	const remainingMs = deadlineEpochMs - nowMs;
	if (remainingMs <= 0) {
		return 0;
	}
	return Math.ceil(remainingMs / 1000);
}
