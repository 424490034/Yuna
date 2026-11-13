/**
 * atomicFileRetry — 原子替换的重试策略与共享工具。
 *
 * 同步与异步路径共用错误判定、退避计算和阶段预算模型；
 * 异步等待使用 setTimeout，同步等待仅在短预算内使用。
 */
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';

/** 异步重试总预算（毫秒） */
export const ASYNC_RETRY_BUDGET_MS = 2_000;

/** 同步薄封装默认预算（毫秒） */
export const SYNC_RETRY_BUDGET_MS = 20;

/** 首次重试等待（毫秒） */
const RENAME_RETRY_INITIAL_MS = 5;

/** 单次重试等待上限（毫秒） */
const RENAME_RETRY_MAX_MS = 100;

/** 单个替换阶段的最大重试次数（防止异常时钟导致死循环） */
const MAX_RETRY_ATTEMPTS = 32;

/** 同步封装单阶段最大重试次数 */
const SYNC_MAX_RETRY_ATTEMPTS = 2;

/** 原子替换选项 */
export interface ReplacePathOptions {
	/** 目标平台（缺省为当前进程平台，供测试注入） */
	platform?: NodeJS.Platform;
	/** 异步路径的 rename 重试总预算（毫秒） */
	retryBudgetMs?: number;
	/** 同步薄封装每个阶段的重试预算（毫秒） */
	syncRetryBudgetMs?: number;
	/** 当前时间函数（供测试注入） */
	now?: () => number;
	/** 同步等待函数（缺省同步等待，供测试注入） */
	sleep?: (ms: number) => void;
	/** 异步等待函数（缺省 setTimeout，供测试注入） */
	sleepAsync?: (ms: number) => Promise<void>;
}

/** 单个替换阶段的重试上下文 */
export interface RetryContext {
	/** 目标平台 */
	platform: NodeJS.Platform;
	/** 当前阶段预算（毫秒） */
	budgetMs: number;
	/** 当前时间函数 */
	now: () => number;
}

/** 读取错误码（非对象或无 code 时返回 undefined） */
export function errorCodeOf(error: unknown): string | undefined {
	if (typeof error !== 'object' || error === null || !('code' in error)) {
		return undefined;
	}
	const code: unknown = error.code;
	return typeof code === 'string' ? code : undefined;
}

/** 是否为 Windows 上可重试的 rename 拒绝 */
export function isTransientRenameDenial(error: unknown, platform: NodeJS.Platform): boolean {
	if (platform !== 'win32') {
		return false;
	}
	const code = errorCodeOf(error);
	return code === 'EPERM' || code === 'EACCES' || code === 'EEXIST';
}

/** 同步等待指定毫秒（仅用于同步薄封装的短重试） */
export function defaultSleep(ms: number): void {
	Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** 异步等待指定毫秒（不占用主线程） */
export function defaultSleepAsync(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 计算第 n 次失败后的退避等待（毫秒） */
function retryDelay(failures: number): number {
	return Math.min(RENAME_RETRY_MAX_MS, RENAME_RETRY_INITIAL_MS * 2 ** failures);
}

/** 带退避重试的同步 rename（每个阶段使用独立 deadline） */
export function renameWithRetrySync(
	sourcePath: string,
	targetPath: string,
	context: RetryContext,
	sleep: (ms: number) => void,
): void {
	const deadline = context.now() + context.budgetMs;
	for (let failures = 0; ; failures += 1) {
		try {
			fs.renameSync(sourcePath, targetPath);
			return;
		} catch (error) {
			if (!isTransientRenameDenial(error, context.platform)) {
				throw error;
			}
			const remaining = deadline - context.now();
			if (failures >= SYNC_MAX_RETRY_ATTEMPTS || remaining <= 0) {
				throw error;
			}
			sleep(Math.min(remaining, retryDelay(failures)));
		}
	}
}

/** 带退避重试的异步 rename（每个阶段使用独立 deadline） */
export async function renameWithRetryAsync(
	sourcePath: string,
	targetPath: string,
	context: RetryContext,
	sleep: (ms: number) => Promise<void>,
): Promise<void> {
	const deadline = context.now() + context.budgetMs;
	for (let failures = 0; ; failures += 1) {
		try {
			await fs.promises.rename(sourcePath, targetPath);
			return;
		} catch (error) {
			if (!isTransientRenameDenial(error, context.platform)) {
				throw error;
			}
			const remaining = deadline - context.now();
			if (failures >= MAX_RETRY_ATTEMPTS || remaining <= 0) {
				throw error;
			}
			await sleep(Math.min(remaining, retryDelay(failures)));
		}
	}
}

/** 组合替换失败与回滚失败的错误信息 */
export function rollbackError(targetPath: string, error: unknown, rollbackFailure: unknown): Error {
	return new Error(`Failed to replace ${targetPath} and restore the previous copy: ${String(rollbackFailure)}`, {
		cause: error,
	});
}

/** 生成备份路径（与目标同级） */
export function backupPathFor(targetPath: string): string {
	return `${targetPath}.${process.pid}.${randomUUID()}.bak`;
}
