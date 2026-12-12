/**
 * startFailureCore — 守护进程启动失败记录与跨调用退避。
 *
 * 锁持有者启动失败时写入 `start-failure.json`，监听成功后删除；客户端在 spawn 前读取，
 * 对持久失败（运行目录不可用、端点不可 bind 等）按尝试次数指数退避，
 * 避免每次拨号都拉起一个守护进程并产生日志风暴。
 */

import * as fs from 'node:fs/promises';
import * as path from 'node:path';

import { describeEndpoint } from './ipc';
import { resolveDaemonEndpoint } from './paths';

/** 首次失败后的等待时间（毫秒），每次重复翻倍 */
const RETRY_BASE_MS = 5_000;

/** 重复失败之间的最长等待时间（毫秒） */
const RETRY_MAX_MS = 10 * 60_000;

/** 启动失败记录 */
export interface DaemonStartFailure {
	/** 失败守护进程原计划服务的端点 */
	address: string;
	/** 失败消息 */
	message: string;
	/** OS 错误码（存在时） */
	code?: string;
	/** 同类失败首次发生时间（epoch ms） */
	firstAt: number;
	/** 最近一次失败时间（epoch ms） */
	lastAt: number;
	/** 同地址/消息/错误码的连续失败次数 */
	attempts: number;
}

/** 启动失败记录的落盘路径 */
export function daemonStartFailurePath(dir: string): string {
	return path.join(dir, 'start-failure.json');
}

/**
 * 解析守护进程端点标识：端点不可解析（如非法 TCP 配置）时回落到运行时目录，
 * 保证服务端记录与客户端比较使用同一口径。
 * @param dir 运行时目录
 * @returns 端点标识
 */
export function resolveDaemonAddress(dir: string): string {
	try {
		return describeEndpoint(resolveDaemonEndpoint(dir));
	} catch {
		return dir;
	}
}

/** 下一次允许尝试启动的时刻（epoch ms） */
export function startRetryAt(failure: DaemonStartFailure): number {
	const exponent = Math.max(0, failure.attempts - 1);
	return failure.lastAt + Math.min(RETRY_BASE_MS * 2 ** exponent, RETRY_MAX_MS);
}

/** 提取错误消息 */
function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

/** 提取错误码 */
function errorCode(error: unknown): string | undefined {
	if (typeof error !== 'object' || error === null || !('code' in error)) {
		return undefined;
	}
	const code: unknown = error.code;
	return typeof code === 'string' ? code : undefined;
}

/** 判定是否文件不存在错误 */
function isEnoent(error: unknown): boolean {
	return errorCode(error) === 'ENOENT';
}

/** 校验并解析失败记录 */
function parseStartFailure(value: unknown): DaemonStartFailure | undefined {
	if (typeof value !== 'object' || value === null) {
		return undefined;
	}
	const record = value as Record<string, unknown>;
	const { address, message, code, firstAt, lastAt, attempts } = record;
	if (typeof address !== 'string' || typeof message !== 'string') {
		return undefined;
	}
	if (typeof firstAt !== 'number' || typeof lastAt !== 'number' || typeof attempts !== 'number') {
		return undefined;
	}
	if (code !== undefined && typeof code !== 'string') {
		return undefined;
	}
	return { address, message, firstAt, lastAt, attempts, ...(code === undefined ? {} : { code }) };
}

/**
 * 读取当前失败记录；文件缺失返回 undefined，损坏记录按无退避处理。
 * @param dir 运行时目录
 * @returns 失败记录
 */
export async function readStartFailure(dir: string): Promise<DaemonStartFailure | undefined> {
	let text: string;
	try {
		text = await fs.readFile(daemonStartFailurePath(dir), 'utf8');
	} catch (error) {
		if (isEnoent(error)) {
			return undefined;
		}
		throw error;
	}
	try {
		return parseStartFailure(JSON.parse(text));
	} catch {
		// info 撕裂或异源文件不提供退避，下一次失败会重写
		return undefined;
	}
}

/**
 * 记录一次启动失败（调用方应持有守护进程锁）。
 * 同类失败保留首次时间并累加次数；不同失败重新计数。
 * @param dir 运行时目录
 * @param error 失败原因
 * @param address 失败端点标识
 * @returns 写入后的失败记录
 */
export async function recordStartFailure(
	dir: string,
	error: unknown,
	address: string,
): Promise<DaemonStartFailure> {
	const now = Date.now();
	const message = errorMessage(error);
	const code = errorCode(error);
	const previous = await readStartFailure(dir).catch(() => undefined);
	const failure: DaemonStartFailure =
		previous && previous.address === address && previous.message === message && previous.code === code
			? { ...previous, lastAt: now, attempts: previous.attempts + 1 }
			: { address, message, firstAt: now, lastAt: now, attempts: 1, ...(code === undefined ? {} : { code }) };
	await fs.mkdir(dir, { recursive: true }).catch(() => undefined);
	const file = daemonStartFailurePath(dir);
	const temp = `${file}.${process.pid}.tmp`;
	await fs.writeFile(temp, JSON.stringify(failure), 'utf8');
	await fs.rename(temp, file);
	return failure;
}

/**
 * 清除失败记录（守护进程监听成功或需立即重试时调用）。
 * @param dir 运行时目录
 */
export async function clearStartFailure(dir: string): Promise<void> {
	await fs.rm(daemonStartFailurePath(dir), { force: true }).catch(() => undefined);
}

/**
 * 生成可操作的失败描述。
 * @param failure 失败记录
 * @param dir 运行时目录
 * @returns 描述文本
 */
export function describeStartFailure(failure: DaemonStartFailure, dir: string): string {
	const code = failure.code ? ` (${failure.code})` : '';
	const times =
		failure.attempts > 1
			? ` ${failure.attempts} times since ${new Date(failure.firstAt).toISOString()}`
			: '';
	return `The daemon failed to start${times} at ${failure.address}: ${failure.message}${code}. Runtime dir: ${dir}.`;
}

/**
 * 客户端侧退避错误：记录仍在有效期内时拒绝新的 spawn。
 * @param failure 失败记录
 * @param dir 运行时目录
 * @returns 错误对象
 */
export function startBackoffError(failure: DaemonStartFailure, dir: string): Error {
	const retryAt = new Date(startRetryAt(failure)).toISOString();
	return new Error(
		`${describeStartFailure(failure, dir)} Next start attempt after ${retryAt}; remove ${daemonStartFailurePath(
			dir,
		)} to retry now.`,
	);
}
