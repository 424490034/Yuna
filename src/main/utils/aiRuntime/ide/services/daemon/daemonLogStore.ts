/**
 * daemonLogStore — 服务日志的落盘与读取（追加写 + 大小轮转保留一代）。
 *
 * 轮转策略：当前代超过阈值时把当前代改名为上一代并新建当前代。
 * 显式重启时轮转（保留上一代供排查），自动重启时续写当前代。
 */

import fs from 'node:fs';

import { previousServiceLogPath, serviceLogPath } from './serviceLogCore';

/** 日志落盘句柄 */
export type DaemonLogStore = {
	/** 追加写入 */
	append: (text: string) => void;
	/** 读取当前代全文 */
	read: () => string;
	/** 当前代字节数 */
	bytes: () => number;
	/** 关闭并落盘 */
	close: () => void;
	/** 轮转：当前代改名为上一代并新建当前代 */
	rotate: () => void;
};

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
		read: () => {
			try {
				return fs.readFileSync(logPath, 'utf8');
			} catch {
				// info 日志文件不可读：按空内容处理
				return '';
			}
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
