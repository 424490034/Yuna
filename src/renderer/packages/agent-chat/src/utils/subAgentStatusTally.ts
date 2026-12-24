/** 状态汇总输入：仅依赖 status 字段，兼容快照条目与测试桩 */
export type SubAgentStatusLike = {
	status: string;
};

/** 子代理卡片组状态汇总结果；completionText 为「完成数/总数」文本片段 */
export type SubAgentStatusSummary = {
	total: number;
	completed: number;
	running: number;
	failed: number;
	pending: number;
	stopped: number;
	closed: number;
	other: number;
	completionText: string;
};

/**
 * 汇总一组子代理卡片的状态计数。
 * 计数以 agent.status 为准：waiting_input 归入 pending，未知状态归入 other；
 * completionText 仅返回「完成数/总数」片段，具体文案由界面层按语言拼接。
 */
export function summarizeSubAgentStatuses(
	agents: readonly SubAgentStatusLike[]
): SubAgentStatusSummary {
	// info 逐条累计各状态数量，unknown 统一落到 other，避免未知状态被误算成完成
	const total = agents.length;
	let completed = 0;
	let running = 0;
	let failed = 0;
	let pending = 0;
	let stopped = 0;
	let closed = 0;
	let other = 0;
	for (const agent of agents) {
		switch (agent.status) {
			case 'completed':
				completed += 1;
				break;
			case 'running':
				running += 1;
				break;
			case 'failed':
				failed += 1;
				break;
			case 'waiting_input':
				pending += 1;
				break;
			case 'stopped':
				stopped += 1;
				break;
			case 'closed':
				closed += 1;
				break;
			default:
				other += 1;
				break;
		}
	}
	return {
		total,
		completed,
		running,
		failed,
		pending,
		stopped,
		closed,
		other,
		completionText: `${completed}/${total}`,
	};
}
