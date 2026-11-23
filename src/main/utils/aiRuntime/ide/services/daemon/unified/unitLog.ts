/**
 * unitLog — 单位输出日志。
 *
 * 日志落盘并可跨守护进程换届读取；读取按字节游标增量返回，
 * 支持头部/尾部行数与关键字过滤，单次返回有大小上限。
 */

import fs from 'node:fs';
import path from 'node:path';

import { unitLogDir } from './paths';

/** 单文件上限（字节） */
const MAX_LOG_BYTES = 25 * 1024 * 1024;

/** 单次读取上限（字节） */
const LOG_READ_BYTES = 2 * 1024 * 1024;

/** 日志文件 */
const LOG_FILE = 'output.log';

/** 上一代日志文件 */
const PREVIOUS_LOG_FILE = 'output.previous.log';

/** 读取窗口参数 */
export interface LogReadOptions {
	head: boolean;
	lines: number;
	grep?: string;
}

/** 单位日志 */
export interface UnitLog {
	append(text: string): void;
	bytes(): number;
	/** 从字节游标读取增量 */
	readFrom(cursor: number): Promise<{ text: string; cursor: number }>;
	/** 按头/尾与关键字过滤读取 */
	read(options: LogReadOptions): Promise<string>;
	close(): Promise<void>;
}

/** 错误码 */
function isEnoent(error: unknown): boolean {
	return typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT';
}

/** 取文件片段（超大文件只读头/尾窗口） */
async function readWindow(file: string, head: boolean): Promise<string> {
	try {
		const stat = await fs.promises.stat(file);
		if (stat.size <= LOG_READ_BYTES) return await fs.promises.readFile(file, 'utf8');
		const handle = await fs.promises.open(file, 'r');
		try {
			const start = head ? 0 : Math.max(0, stat.size - LOG_READ_BYTES);
			const buffer = Buffer.alloc(LOG_READ_BYTES);
			const { bytesRead } = await handle.read(buffer, 0, LOG_READ_BYTES, start);
			return buffer.subarray(0, bytesRead).toString('utf8');
		} finally {
			await handle.close();
		}
	} catch (error) {
		if (isEnoent(error)) return '';
		throw error;
	}
}

/** 末 N 行（末尾换行不额外算一行） */
export function tailLines(text: string, maxLines: number): string {
	const trimmed = text.endsWith('\n') ? text.slice(0, -1) : text;
	if (maxLines <= 0) return trimmed.endsWith('\n') ? trimmed : `${trimmed}\n`;
	const lines = trimmed.split('\n');
	const sliced = lines.slice(-maxLines).join('\n');
	return `${sliced}\n`;
}

/** 头 N 行 */
export function headLines(text: string, maxLines: number): string {
	if (maxLines <= 0) return text;
	return text.split('\n').slice(0, maxLines).join('\n') + (text.includes('\n') ? '\n' : '');
}

/** 关键字过滤（逐行包含） */
export function grepLines(text: string, keyword: string): string {
	if (keyword === '') return text;
	return text
		.split('\n')
		.filter((line) => line.includes(keyword))
		.join('\n');
}

/** 打开单位日志 */
export async function openUnitLog(dir: string, unitId: string): Promise<UnitLog> {
	const logDir = unitLogDir(dir, unitId);
	await fs.promises.mkdir(logDir, { recursive: true });
	const file = path.join(logDir, LOG_FILE);
	const previous = path.join(logDir, PREVIOUS_LOG_FILE);
	let bytes = 0;
	try {
		bytes = (await fs.promises.stat(file)).size;
	} catch {
		bytes = 0;
	}
	let chain: Promise<void> = Promise.resolve();
	let closed = false;

	/** 轮转 */
	const rotate = async (): Promise<void> => {
		try {
			await fs.promises.rm(previous, { force: true });
			await fs.promises.rename(file, previous);
		} catch {
			// 轮转失败时继续写当前文件，避免丢日志。
		}
		bytes = 0;
	};

	/** 单次追加 */
	const appendOne = async (text: string): Promise<void> => {
		if (text === '') return;
		if (bytes >= MAX_LOG_BYTES) await rotate();
		await fs.promises.appendFile(file, text, 'utf8');
		bytes += Buffer.byteLength(text, 'utf8');
	};

	return {
		append: (text: string) => {
			if (closed) return;
			const payload = text;
			chain = chain.then(() => appendOne(payload)).catch(() => undefined);
		},
		bytes: () => bytes,
		readFrom: async (cursor: number) => {
			await chain;
			let size = 0;
			try {
				size = (await fs.promises.stat(file)).size;
			} catch (error) {
				if (isEnoent(error)) return { text: '', cursor: 0 };
				throw error;
			}
			const start = cursor < 0 || cursor > size ? 0 : cursor;
			if (start === size) return { text: '', cursor: size };
			const handle = await fs.promises.open(file, 'r');
			try {
				const length = Math.min(size - start, LOG_READ_BYTES);
				const buffer = Buffer.alloc(length);
				const { bytesRead } = await handle.read(buffer, 0, length, start);
				return { text: buffer.subarray(0, bytesRead).toString('utf8'), cursor: start + bytesRead };
			} finally {
				await handle.close();
			}
		},
		read: async (options: LogReadOptions) => {
			await chain;
			const current = await readWindow(file, options.head);
			const text = options.head ? current : (await readWindow(previous, false)) + current;
			const filtered = options.grep ? grepLines(text, options.grep) : text;
			return options.head ? headLines(filtered, options.lines) : tailLines(filtered, options.lines);
		},
		close: async () => {
			closed = true;
			await chain;
		},
	};
}
