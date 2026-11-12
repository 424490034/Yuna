/**
 * 安全扫描进度核心：超时解析、进度快照与耗时文案。
 */
import type { SecurityScanProgress, SecurityScanSubagentProgress } from './types';

/** 默认扫描总超时：10 分钟 */
export const DEFAULT_SECURITY_SCAN_TIMEOUT_MS = 10 * 60_000;

/** 进度心跳间隔：5 秒 */
export const SECURITY_SCAN_PROGRESS_HEARTBEAT_MS = 5_000;

/** 最近产出保留长度 */
const LAST_OUTPUT_MAX_CHARS = 280;

/**
 * 解析扫描超时：按顺序取首个合法正数，缺省 10 分钟。
 * @param values 候选超时（毫秒）
 * @returns 生效超时
 */
export function resolveSecurityScanTimeoutMs(...values: Array<number | undefined>): number {
	for (const value of values) {
		if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value;
	}
	return DEFAULT_SECURITY_SCAN_TIMEOUT_MS;
}

/** 截断最近产出（去空白后保留尾部） */
function clampLastOutput(text: string | undefined): string | undefined {
	const trimmed = (text ?? '').trim();
	if (!trimmed) return undefined;
	return trimmed.length > LAST_OUTPUT_MAX_CHARS ? trimmed.slice(-LAST_OUTPUT_MAX_CHARS) : trimmed;
}

/**
 * 构造进度快照。
 * @param input 起算时间、当前时间与最近上报
 * @returns 进度快照
 */
export function buildSecurityScanProgress(input: {
	startedAtMs: number;
	latest: SecurityScanSubagentProgress;
	nowMs?: number;
}): SecurityScanProgress {
	const nowMs = input.nowMs ?? Date.now();
	const lastOutput = clampLastOutput(input.latest.lastOutput);
	return {
		elapsedMs: Math.max(input.latest.elapsedMs, nowMs - input.startedAtMs),
		...(lastOutput ? { lastOutput } : {}),
		...(typeof input.latest.completionPercent === 'number'
			? { completionPercent: input.latest.completionPercent }
			: {}),
		updatedAt: new Date(nowMs).toISOString(),
	};
}

/**
 * 耗时文案。
 * @param elapsedMs 已耗时（毫秒）
 * @returns 秒或分秒文案
 */
export function formatSecurityScanElapsed(elapsedMs: number): string {
	const totalSeconds = Math.max(0, Math.floor(elapsedMs / 1000));
	const minutes = Math.floor(totalSeconds / 60);
	const seconds = totalSeconds % 60;
	return minutes > 0 ? `${minutes} 分 ${seconds} 秒` : `${seconds} 秒`;
}
