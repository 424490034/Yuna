/**
 * daemonLogStore — 服务日志的落盘与读取（追加写 + 大小轮转保留一代）。
 *
 * 轮转策略：当前代超过阈值时把当前代改名为上一代并新建当前代。
 * 显式重启时轮转（保留上一代供排查），自动重启时续写当前代。
 */

import fs from 'node:fs';

import { previousServiceLogPath, serviceLogPath } from './serviceLogCore';

/** 增量读取分块大小（字节） */
const LOG_READ_CHUNK_BYTES = 64 * 1024;

/** 单次增量读取上限（字节） */
const LOG_READ_MAX_BYTES = 256 * 1024;

/** 日志落盘句柄 */
export type DaemonLogStore = {
	/** 追加写入 */
	append: (text: string) => void;
	/** 按字节游标增量读取（游标越界时从文件头重读） */
	readFrom: (cursor: number, maxBytes?: number) => { text: string; cursor: number };
	/** 读取文件尾部窗口 */
	readTail: (maxBytes?: number) => string;
	/** 当前代字节数 */
	bytes: () => number;
	/** 关闭并落盘 */
	close: () => void;
	/** 轮转：当前代改名为上一代并新建当前代 */
	rotate: () => void;
};

/**
 * 读取文件大小（文件缺失按 0 处理）。
 * @param filePath 文件路径
 * @returns 字节数
 */
function statSize(filePath: string): number {
	try {
		return fs.statSync(filePath).size;
	} catch {
		// info 文件不存在或不可读：按空文件处理
		return 0;
	}
}

/**
 * 按 64KB 分块读取指定区间。
 * @param filePath 文件路径
 * @param start 起始偏移
 * @param length 读取长度
 * @returns 文本与结束偏移
 */
function readRange(
	filePath: string,
	start: number,
	length: number,
): { text: string; end: number } {
	if (length <= 0) {
		return { text: '', end: start };
	}
	const handle = fs.openSync(filePath, 'r');
	let text = '';
	let position = start;
	const end = start + length;
	try {
		while (position < end) {
			const chunkBytes = Math.min(LOG_READ_CHUNK_BYTES, end - position);
			const buffer = Buffer.allocUnsafe(chunkBytes);
			const bytesRead = fs.readSync(handle, buffer, 0, chunkBytes, position);
			if (bytesRead <= 0) {
				break;
			}
			text += buffer.subarray(0, bytesRead).toString('utf8');
			position += bytesRead;
		}
	} finally {
		fs.closeSync(handle);
	}
	return { text, end: position };
}

/**
 * 约束单次读取字节数（非法值回退默认上限）。
 * @param maxBytes 请求字节数
 * @returns 合法读取字节数
 */
function clampReadBytes(maxBytes: number): number {
	const safe = Number.isFinite(maxBytes)
		? Math.floor(maxBytes)
		: LOG_READ_MAX_BYTES;
	return Math.max(1, Math.min(LOG_READ_MAX_BYTES, safe));
}

/**
 * 创建日志存储（新建当前代，保留磁盘上可能存在的上一代）。
 * @param serviceDir 服务目录
 * @returns 日志存储句柄
 */
export function createDaemonLogStore(serviceDir: string): DaemonLogStore {
	fs.mkdirSync(serviceDir, { recursive: true });
	const logPath = serviceLogPath(serviceDir);
	let handle = fs.openSync(logPath, 'a');
	let currentBytes = fs.statSync(logPath).size;
	const close = (): void => {
		try {
			fs.closeSync(handle);
		} catch {
			// info 句柄已被关闭：关闭操作视为完成
		}
	};
	const rotate = (): void => {
		close();
		try {
			fs.rmSync(previousServiceLogPath(serviceDir), { force: true });
			fs.renameSync(logPath, previousServiceLogPath(serviceDir));
		} catch {
			// info 轮转失败：保留当前代内容，下一次追加时按字节数再判断
		}
		handle = fs.openSync(logPath, 'a');
		currentBytes = 0;
	};
	return {
		append: (text: string) => {
			if (!text) {
				return;
			}
			const size = Buffer.byteLength(text, 'utf8');
			// info 超过阈值即轮转（保留一代）：否则长跑服务的日志会无界增长
			if (currentBytes > 0 && shouldRotateLog(currentBytes, size)) {
				rotate();
			}
			fs.writeSync(handle, text, undefined, 'utf8');
			currentBytes += size;
		},
		readFrom: (cursor: number, maxBytes = LOG_READ_MAX_BYTES) => {
			const size = statSize(logPath);
			const limit = clampReadBytes(maxBytes);
			// info 游标越界（轮转/截断）时从文件头重读，避免永远读不到新内容
			const start = cursor < 0 || cursor > size ? 0 : cursor;
			const length = Math.min(size - start, limit);
			const range = readRange(logPath, start, length);
			return { text: range.text, cursor: range.end };
		},
		readTail: (maxBytes = LOG_READ_MAX_BYTES) => {
			const size = statSize(logPath);
			const limit = clampReadBytes(maxBytes);
			const start = Math.max(0, size - limit);
			return readRange(logPath, start, size - start).text;
		},
		bytes: () => currentBytes,
		close,
		rotate,
	};
}

/** 日志轮转阈值（字节）：与服务日志核心一致 */
const LOG_MAX_BYTES = 25 * 1024 * 1024;

/**
 * 判定日志是否需要轮转。
 * @param currentBytes 当前代字节数
 * @param incomingBytes 待写入字节数
 * @returns 是否需要轮转
 */
export function shouldRotateLog(currentBytes: number, incomingBytes: number): boolean {
	return currentBytes + incomingBytes > LOG_MAX_BYTES;
}

/**
 * 读取上一代日志内容。
 * @param serviceDir 服务目录
 * @returns 上一代日志文本；不存在时为空串
 */
export function readPreviousLog(serviceDir: string): string {
	try {
		return fs.readFileSync(previousServiceLogPath(serviceDir), 'utf8');
	} catch {
		// info 上一代日志不存在：按空内容处理
		return '';
	}
}
