/**
 * terminalSessionLifecycleCore — 终端会话收尾状态机与分平台收尾计划（纯逻辑）。
 *
 * 收尾不再「kill 后立即删表」：
 * - kill 只把会话推进到 closing，等待 pty 退出事件；
 * - 退出后进入 exited 并保留输出（一次性命令的 detached 接管）；
 * - 输出保留期结束（retainExpired）或显式释放（dispose）才删除表项。
 * 状态机同时暴露 killRequested / escalated，供服务层决定强杀与延迟释放时机。
 */

/** 会话生命周期阶段 */
export type TerminalSessionPhase = 'running' | 'closing' | 'exited' | 'disposed';

/** 会话生命周期状态 */
export interface TerminalSessionLifecycle {
	/** 当前阶段 */
	phase: TerminalSessionPhase;
	/** 是否已请求关闭（等待退出） */
	killRequested: boolean;
	/** 是否已升级为进程树强杀 */
	escalated: boolean;
	/** 输出是否仍被保留（detached 输出接管） */
	outputRetained: boolean;
}

/** 生命周期事件 */
export type TerminalLifecycleEvent =
	| { type: 'kill' }
	| { type: 'exit' }
	| { type: 'escalate' }
	| { type: 'retainExpired' }
	| { type: 'dispose' };

/** 分平台收尾计划（毫秒） */
export interface TerminalTeardownPlan {
	/** 是否按进程树强杀（Windows ConPTY 子进程） */
	forceTreeKill: boolean;
	/** 从 kill 到强杀的等待时间 */
	forceKillDelayMs: number;
	/** 退出后冲刷待广播输出的等待时间 */
	outputDrainMs: number;
	/** 一次性命令退出后 detached 输出保留窗口 */
	detachedRetainMs: number;
}

/** 创建初始生命周期状态 */
export function createTerminalLifecycle(): TerminalSessionLifecycle {
	return { phase: 'running', killRequested: false, escalated: false, outputRetained: false };
}

/** 已处置状态（收敛终点） */
function disposedState(): TerminalSessionLifecycle {
	return { phase: 'disposed', killRequested: true, escalated: false, outputRetained: false };
}

/**
 * 推进生命周期状态。
 * @param state 当前状态
 * @param event 生命周期事件
 * @returns 新状态（永不原地修改）
 */
export function reduceTerminalLifecycle(
	state: TerminalSessionLifecycle,
	event: TerminalLifecycleEvent,
): TerminalSessionLifecycle {
	if (state.phase === 'disposed') {
		return state;
	}
	switch (event.type) {
		case 'kill':
			// 已退出的会话被显式关闭：无需等待，直接进入处置
			if (state.phase === 'exited') {
				return disposedState();
			}
			return { ...state, phase: 'closing', killRequested: true };
		case 'exit':
			return {
				...state,
				phase: 'exited',
				outputRetained: true,
			};
		case 'escalate':
			return state.phase === 'closing' ? { ...state, escalated: true } : state;
		case 'retainExpired':
			return state.phase === 'exited'
				? { ...state, phase: 'disposed', outputRetained: false }
				: state;
		case 'dispose':
			return disposedState();
		default:
			return state;
	}
}

/**
 * 生成分平台收尾计划。
 * Windows 的 pty 退出可能不覆盖 ConPTY 子进程，强杀更早且按进程树执行。
 * @param platform 运行平台
 * @returns 收尾计划
 */
export function planTerminalTeardown(platform: NodeJS.Platform): TerminalTeardownPlan {
	if (platform === 'win32') {
		return {
			forceTreeKill: true,
			forceKillDelayMs: 750,
			outputDrainMs: 250,
			detachedRetainMs: 30_000,
		};
	}
	return {
		forceTreeKill: false,
		forceKillDelayMs: 1_500,
		outputDrainMs: 120,
		detachedRetainMs: 30_000,
	};
}
