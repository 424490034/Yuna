/**
 * waitKernelLadder — 空闲等待阶梯、单目标顶层窗口与配置上限归一化（纯逻辑）。
 */

/** 空闲等待阶梯（毫秒）：多目标空闲等待上限逐级放宽，顶层基础窗口为 4 分钟 */
export const WAIT_LADDER_MS = [5_000, 240_000] as const;

/** 阶梯顶层下标 */
export const WAIT_TOP_RUNG = WAIT_LADDER_MS.length - 1;

/** 两次空闲等待间隔超过该值视为中间做过别的事，阶梯回到起点 */
export const WAIT_LADDER_RESET_MS = 60_000;

/** 连续空闲等待达到该级别后附加「先推进别的任务」提醒 */
export const WAIT_IDLE_NOTICE_RUNG = 1;

/** 缺省单次等待上限（阶梯起点） */
export const WAIT_DEFAULT_LIMIT_MS = WAIT_LADDER_MS[0];

/** 单次等待基础上限（阶梯顶层基础窗口；长缓存时顶层可放宽至 WAIT_TOP_MAX_MS） */
export const WAIT_MAX_LIMIT_MS = WAIT_LADDER_MS[WAIT_TOP_RUNG];

/** 等待绝对上限（毫秒）：长缓存下顶层最多放宽到 30 分钟 */
export const WAIT_TOP_MAX_MS = 30 * 60_000;

/** 等待相对提示缓存寿命预留的余量（毫秒） */
export const WAIT_CACHE_MARGIN_MS = 60_000;

/** 定时器可接受的最大延迟（毫秒），超过会立即触发 */
export const WAIT_TIMER_MAX_MS = 2_147_483_647;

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
	/** 下一次背靠背等待实际可获得的窗口（毫秒） */
	nextWindowMs?: number;
}

/** 一次等待的窗口计划 */
export interface WaitWindowPlan {
	/** 本次等待记录的空闲级别 */
	rung: number;
	/** 本次生效的等待窗口（毫秒） */
	windowMs: number;
	/** 下一次背靠背等待可获得的窗口（毫秒） */
	nextWindowMs: number;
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
	return Math.min(Math.max(Math.floor(rung), 0), WAIT_TOP_RUNG);
}

/**
 * 归一配置/请求窗口：非数字、非有限数或非正数视为未设置（返回 0）。
 * @param value 原始窗口（毫秒）
 * @returns 0 到定时器上限之间的整数毫秒
 */
export function normalizeWaitWindowRequest(value: unknown): number {
	if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
		return 0;
	}
	return Math.min(Math.floor(value), WAIT_TIMER_MAX_MS);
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
 * 计算等待顶层窗口：已知缓存寿命时取「寿命减余量」，不低于阶梯顶层 4 分钟下限、
 * 不超过 30 分钟绝对上限；未知或非法缓存寿命时取阶梯顶层 4 分钟。
 * 长缓存（如 1 小时）会话下等到更久再返回，返回时仍命中热缓存、每小时请求数更少。
 * @param cacheTtlMs 提示缓存寿命（毫秒；缺省或非法时取基础上限）
 * @returns 顶层窗口（毫秒）
 */
export function resolveAgentWaitTopMs(cacheTtlMs?: number): number {
	if (typeof cacheTtlMs !== 'number' || !Number.isFinite(cacheTtlMs) || cacheTtlMs <= 0) {
		return WAIT_MAX_LIMIT_MS;
	}
	return Math.min(
		Math.max(Math.round(cacheTtlMs) - WAIT_CACHE_MARGIN_MS, WAIT_MAX_LIMIT_MS),
		WAIT_TOP_MAX_MS,
	);
}

/**
 * 读取指定级别窗口；顶层使用缓存寿命派生的上限。
 * @param rung 阶梯级别
 * @param topWindowMs 顶层窗口
 * @returns 窗口时长（毫秒）
 */
function windowAtRung(rung: number, topWindowMs: number): number {
	return clampWaitRung(rung) === WAIT_TOP_RUNG ? topWindowMs : waitLadderWindowMs(rung);
}

/**
 * 计算本次等待窗口：单目标直接取顶层，多目标按阶梯，再与配置上限、显式 timeout 取最小。
 * @param input 目标数量、阶梯级别、显式 timeout、缓存寿命与配置上限
 * @returns 本次窗口与下一次窗口计划
 */
export function resolveWaitWindowPlan(input: {
	/** 模型显式 timeout（毫秒；0/非法值不参与缩短） */
	requestedMs?: number;
	/** 当前阶梯级别 */
	rung: number;
	/** 本次等待目标数量 */
	targetCount: number;
	/** 配置上限（毫秒；0/非法值不设上限） */
	configuredMs?: number;
	/** 提示缓存寿命（毫秒；用于推导顶层上限） */
	cacheTtlMs?: number;
}): WaitWindowPlan {
	// info 单目标没有别的可做，直接取顶层窗口；多目标仍按背靠背阶梯
	const rung = input.targetCount === 1 ? WAIT_TOP_RUNG : clampWaitRung(input.rung);
	const configuredCap = normalizeWaitWindowRequest(input.configuredMs);
	const requestedCap = normalizeWaitWindowRequest(input.requestedMs);
	const topWindowMs = resolveAgentWaitTopMs(input.cacheTtlMs);
	const baseWindowMs = windowAtRung(rung, topWindowMs);
	const nextBaseWindowMs = windowAtRung(clampWaitRung(rung) + 1, topWindowMs);
	// info 有效窗口 = min(单目标最大窗口/多目标阶梯, 配置上限, 显式 timeout)
	const windowMs = Math.min(
		baseWindowMs,
		configuredCap > 0 ? configuredCap : baseWindowMs,
		requestedCap > 0 ? requestedCap : baseWindowMs,
	);
	// info 下一次窗口只受配置上限约束，显式 timeout 仅作用于当前调用
	const nextWindowMs =
		configuredCap > 0 ? Math.min(nextBaseWindowMs, configuredCap) : nextBaseWindowMs;
	return { rung, windowMs, nextWindowMs };
}
