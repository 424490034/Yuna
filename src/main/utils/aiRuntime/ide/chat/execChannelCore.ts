/**
 * execChannelCore — agent 命令执行通道判定与超时契约核心。
 *
 * 纯函数模块：通道由工具参数显式选择（pty > 后台 > 前台），不由命令文本或运行时长猜测；
 * 超时单位秒，区间 1–3600，缺省 300，0 表示不设命令截止时间，超界钳制并回显。
 */

/** 执行通道 */
export type ExecChannel = 'pty' | 'background' | 'foreground';

/** 超时下限（秒） */
export const COMMAND_TIMEOUT_MIN_SEC = 1;

/** 超时上限（秒） */
export const COMMAND_TIMEOUT_MAX_SEC = 3600;

/** 超时缺省值（秒） */
export const COMMAND_TIMEOUT_DEFAULT_SEC = 300;

/** 按工具参数解析执行通道（pty 优先于后台化请求） */
export function resolveExecChannel(input: { pty?: boolean; async?: boolean }): ExecChannel {
	if (input.pty === true) {
		return 'pty';
	}
	if (input.async === true) {
		return 'background';
	}
	return 'foreground';
}

/**
 * 通道参数组合校验：pty 与 async 同时指定时给出明确说明。
 *
 * @param input 工具参数
 * @returns 冲突说明；无冲突时为 null
 */
export function describeChannelConflict(input: { pty?: boolean; async?: boolean }): string | null {
	if (input.pty === true && input.async === true) {
		return 'pty:true and async:true cannot be combined: a pty command already runs in a persistent session, so it is not backgrounded.';
	}
	return null;
}

/** 超时解析结果（deadlineSec 为 null 表示不设命令截止时间） */
export type CommandTimeoutResolution = {
	/** 生效的命令截止时间（秒）；null 表示不设截止时间 */
	deadlineSec: number | null;
	/** 是否发生了钳制 */
	clamped: boolean;
	/** 模型请求的原始值（秒）；未提供时为 null */
	requestedSec: number | null;
	/** 钳制原因说明（回显用）；未钳制时为空串 */
	limit: string;
};

/**
 * 解析命令截止时间。
 *
 * 规则：0 表示不设命令截止时间；未提供取缺省值；先按全局上限封顶，
 * 再套用本工具的上下界；超界时钳制并由调用方回显。
 *
 * @param requestedSec 模型请求的超时（秒）
 * @param globalMaxSec 全局上限（秒）；非正数表示无全局上限
 * @returns 超时解析结果
 */
export function resolveCommandTimeoutSec(
	requestedSec?: number,
	globalMaxSec?: number,
): CommandTimeoutResolution {
	if (requestedSec === undefined || typeof requestedSec !== 'number' || !Number.isFinite(requestedSec)) {
		return {
			deadlineSec: COMMAND_TIMEOUT_DEFAULT_SEC,
			clamped: false,
			requestedSec: null,
			limit: '',
		};
	}
	if (requestedSec === 0) {
		return { deadlineSec: null, clamped: false, requestedSec: 0, limit: '' };
	}
	const hasGlobalCap = globalMaxSec !== undefined && globalMaxSec > 0;
	const capped = hasGlobalCap ? Math.min(requestedSec, globalMaxSec as number) : requestedSec;
	const effective = Math.max(COMMAND_TIMEOUT_MIN_SEC, Math.min(COMMAND_TIMEOUT_MAX_SEC, capped));
	const clamped = effective !== requestedSec;
	// info 钳制原因：被全局上限封顶与被单工具区间钳制的说明不同
	const cappedByGlobal = hasGlobalCap && effective === globalMaxSec && (globalMaxSec as number) < COMMAND_TIMEOUT_MAX_SEC;
	const limit = cappedByGlobal
		? `global tools.maxTimeout ceiling ${globalMaxSec}s`
		: `allowed range ${COMMAND_TIMEOUT_MIN_SEC}-${COMMAND_TIMEOUT_MAX_SEC}s`;
	return { deadlineSec: effective, clamped, requestedSec, limit };
}

/** 钳制回显文案（未钳制时返回空串） */
export function formatTimeoutClampNotice(resolution: CommandTimeoutResolution): string {
	if (!resolution.clamped || resolution.requestedSec === null || resolution.deadlineSec === null) {
		return '';
	}
	return (
		`Timeout clamped to ${resolution.deadlineSec}s ` +
		`(requested ${resolution.requestedSec}s; ${resolution.limit}).`
	);
}
