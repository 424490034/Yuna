/**
 * serviceLogCore — 服务日志的纯逻辑部分（路径、截取、过滤、游标）。
 *
 * 落盘与轮转由守护进程主体负责；本模块只提供可单测的行处理语义。
 */

import path from 'node:path';

/** 当前代日志文件名 */
export const DAEMON_LOG_FILE = 'output.log';

/** 上一代日志文件名 */
export const DAEMON_PREVIOUS_LOG_FILE = 'output.previous.log';

/** 日志轮转阈值（字节） */
export const DAEMON_LOG_MAX_BYTES = 25 * 1024 * 1024;

/** 默认读取尾部行数 */
export const DAEMON_LOG_DEFAULT_TAIL_LINES = 1000;

/** 单次读取最大行数 */
export const DAEMON_LOG_MAX_LINES = 1000;

/**
 * 当前代日志路径。
 * @param serviceDir 服务目录
 * @returns 日志文件路径
 */
export function serviceLogPath(serviceDir: string): string {
	return path.join(serviceDir, DAEMON_LOG_FILE);
}

/**
 * 上一代日志路径。
 * @param serviceDir 服务目录
 * @returns 上一代日志文件路径
 */
export function previousServiceLogPath(serviceDir: string): string {
	return path.join(serviceDir, DAEMON_PREVIOUS_LOG_FILE);
}

/**
 * 按行截取（头部或尾部）。
 * @param text 原始文本
 * @param options 行数与方向
 * @returns 截取后的文本
 */
export function sliceLines(
	text: string,
	options: { lines: number; head: boolean },
): string {
	const count = Math.max(1, Math.min(DAEMON_LOG_MAX_LINES, Math.floor(options.lines)));
	const lines = text.split('\n');
	if (options.head) {
		return lines.slice(0, count).join('\n');
	}
	return lines.slice(Math.max(0, lines.length - count)).join('\n');
}

/**
 * 按关键字逐行正则过滤。
 * @param text 原始文本
 * @param pattern 正则表达式
 * @returns 过滤后的文本
 */
export function filterLinesByKeyword(text: string, pattern: string): string {
	let regex: RegExp;
	try {
		regex = new RegExp(pattern, 'u');
	} catch (err) {
		throw new Error(`invalid log regex: ${err instanceof Error ? err.message : String(err)}`);
	}
	return text
		.split('\n')
		.filter((line) => regex.test(line))
		.join('\n');
}

/**
 * 游标续读：返回游标之后的新内容与新的游标。
 * @param text 当前全文
 * @param cursor 上次水位线（字节偏移）
 * @returns 新内容与新游标
 */
export function readSinceCursor(text: string, cursor: number): { text: string; cursor: number } {
	const total = Buffer.byteLength(text, 'utf8');
	if (cursor >= total) {
		return { text: '', cursor };
	}
	if (cursor < 0) {
		return { text, cursor: total };
	}
	const buffer = Buffer.from(text, 'utf8');
	return { text: buffer.subarray(cursor).toString('utf8'), cursor: total };
}

/**
 * 跟随等待：判断相对上次水位线是否已有新内容。
 * @param text 当前全文
 * @param cursor 上次水位线
 * @returns 是否有新内容
 */
export function hasNewContentSince(text: string, cursor: number): boolean {
	return Buffer.byteLength(text, 'utf8') > cursor;
}
