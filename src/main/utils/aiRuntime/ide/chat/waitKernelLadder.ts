/**
 * waitKernelLadder — 空闲等待阶梯与上限归一化（纯逻辑）。
 */

/** 空闲等待阶梯（毫秒）：单次空闲等待上限逐级放宽 */
export const WAIT_LADDER_MS = [5_000, 10_000, 30_000, 60_000, 300_000] as const;

/** 两次空闲等待间隔超过该值视为中间做过别的事，阶梯回到起点 */
export const WAIT_LADDER_RESET_MS = 60_000;

/** 连续空闲等待达到该级别后附加「先推进别的任务」提醒 */
export const WAIT_IDLE_NOTICE_RUNG = 1;

/** 缺省单次等待上限（阶梯起点） */
export const WAIT_DEFAULT_LIMIT_MS = WAIT_LADDER_MS[0];

/** 单次等待绝对上限（阶梯顶层） */
export const WAIT_MAX_LIMIT_MS = WAIT_LADDER_MS[WAIT_LADDER_MS.length - 1];

/** 空闲等待连续状态：跨多次调用记录级别与累计等待时长 */
export interface WaitIdleStreak {
	/** 最近一次空闲等待所在级别 */
	rung: number;
	/** 最近一次空闲等待结束时刻（毫秒） */
	endedAt: number;
	/** 连续空闲等待累计等待时长（毫秒） */
	waitedMs: number;
}

/** 超时文案附带的阶梯信息 */
export interface WaitElapsedInfo {
	/** 本次实际等待时长（毫秒） */
	waitedMs: number;
	/** 本次等待所在阶梯级别 */
	rung: number;
}

/**
 * 把阶梯级别收敛到合法下标。
 * @param rung 阶梯级别
 * @returns 合法下标
 */
function clampWaitRung(rung: number): number {
	if (!Number.isFinite(rung)) {
		return 0;
	}
	return Math.min(Math.max(Math.floor(rung), 0), WAIT_LADDER_MS.length - 1);
}

/**
 * 计算本次空闲等待所在级别：背靠背等待升一级，间隔过久回到起点。
 * @param streak 上一次空闲等待状态
 * @param now 本次调用开始时刻（毫秒）
 * @returns 本次阶梯级别
 */
export function resolveWaitRung(streak: WaitIdleStreak | undefined, now: number): number {
	if (!streak || now - streak.endedAt >= WAIT_LADDER_RESET_MS) {
		return 0;
	}
	return clampWaitRung(streak.rung + 1);
}

/**
 * 读取指定级别的单次等待窗口。
 * @param rung 阶梯级别
 * @returns 窗口时长（毫秒）
 */
export function waitLadderWindowMs(rung: number): number {
	return WAIT_LADDER_MS[clampWaitRung(rung)];
}

/**
 * 读取紧接着再等待可获得的上限。
 * @param rung 当前阶梯级别
 * @returns 下一次窗口时长（毫秒）
 */
export function waitLadderNextWindowMs(rung: number): number {
	return WAIT_LADDER_MS[clampWaitRung(clampWaitRung(rung) + 1)];
}

/**
 * 归一化等待上限：缺省取当前阶梯窗口，模型只能传更短的上限。
 * @param requested 模型请求的上限（毫秒）
 * @param rung 当前阶梯级别
 * @returns 生效上限（毫秒）
 */
export function resolveWaitLimit(requested: number | undefined, rung: number): number {
	const windowMs = waitLadderWindowMs(rung);
	if (typeof requested !== 'number' || !Number.isFinite(requested) || requested <= 0) {
		return windowMs;
	}
	return Math.min(Math.floor(requested), windowMs);
}
