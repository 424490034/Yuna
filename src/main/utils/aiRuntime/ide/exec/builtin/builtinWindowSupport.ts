/**
 * head/tail 共享窗口：选项解析与行/字节截取。
 *
 * 不支持的选项（例如 tail -f）返回 null，由调用方回退系统 shell。
 */

/** 窗口模式 */
export type WindowMode = 'lines' | 'bytes';

/** 窗口选项 */
export interface WindowOptions {
	/** 截取模式 */
	mode: WindowMode;
	/** 行数或字节数 */
	count: number;
	/** 从不打印文件名头 */
	quiet: boolean;
	/** 始终打印文件名头 */
	verbose: boolean;
	/** 文件操作数 */
	files: string[];
}

/**
 * 解析非负整数计数。
 * @param value 原始文本
 * @returns 计数；非法返回 null
 */
function parseCount(value: string): number | null {
	if (!/^\d+$/.test(value)) return null;
	const parsed = Number(value);
	return Number.isSafeInteger(parsed) ? parsed : null;
}

/**
 * 解析 head/tail 共用的选项与操作数。
 * @param args 参数列表
 * @returns 选项；遇到不支持或非法选项返回 null
 */
export function parseWindowOptions(args: readonly string[]): WindowOptions | null {
	let mode: WindowMode = 'lines';
	let count = 10;
	let quiet = false;
	let verbose = false;
	let endOptions = false;
	const files: string[] = [];
	for (let index = 0; index < args.length; index += 1) {
		const arg = args[index];
		// info 选项结束后全部按文件名处理；单独的 - 表示标准输入
		if (endOptions || arg === '-' || !arg.startsWith('-')) {
			files.push(arg);
			continue;
		}
		if (arg === '--') {
			endOptions = true;
			continue;
		}
		if (arg === '-q' || arg === '--quiet' || arg === '--silent') {
			quiet = true;
			continue;
		}
		if (arg === '-v' || arg === '--verbose') {
			verbose = true;
			continue;
		}
		// info -n NUM / --lines NUM / --lines=NUM
		if (arg === '-n' || arg === '--lines') {
			const value = args[index + 1];
			const parsed = value === undefined ? null : parseCount(value);
			if (parsed === null) return null;
			mode = 'lines';
			count = parsed;
			index += 1;
			continue;
		}
		if (arg.startsWith('--lines=')) {
			const parsed = parseCount(arg.slice('--lines='.length));
			if (parsed === null) return null;
			mode = 'lines';
			count = parsed;
			continue;
		}
		// info -c NUM / --bytes NUM / --bytes=NUM
		if (arg === '-c' || arg === '--bytes') {
			const value = args[index + 1];
			const parsed = value === undefined ? null : parseCount(value);
			if (parsed === null) return null;
			mode = 'bytes';
			count = parsed;
			index += 1;
			continue;
		}
		if (arg.startsWith('--bytes=')) {
			const parsed = parseCount(arg.slice('--bytes='.length));
			if (parsed === null) return null;
			mode = 'bytes';
			count = parsed;
			continue;
		}
		// info 短选项内联写法：-n5 / -c128 与 GNU 裸计数 -5
		const inline = /^-([nc])(\d+)$/.exec(arg);
		if (inline) {
			mode = inline[1] === 'n' ? 'lines' : 'bytes';
			count = Number(inline[2]);
			continue;
		}
		if (/^-\d+$/.test(arg)) {
			mode = 'lines';
			count = Number(arg.slice(1));
			continue;
		}
		// info 其余选项（如 tail -f）无法在进程内等价实现，回退系统 shell
		return null;
	}
	return { mode, count, quiet, verbose, files };
}

/**
 * 取文本前 count 行（保留行尾换行）。
 * @param text 输入文本
 * @param count 行数
 * @returns 截取结果
 */
export function takeHeadLines(text: string, count: number): string {
	if (count <= 0) return '';
	let index = -1;
	let found = 0;
	while (found < count) {
		const next = text.indexOf('\n', index + 1);
		if (next === -1) return text;
		index = next;
		found += 1;
	}
	return text.slice(0, index + 1);
}

/**
 * 取文本后 count 行（保留行尾换行）。
 * @param text 输入文本
 * @param count 行数
 * @returns 截取结果
 */
export function takeTailLines(text: string, count: number): string {
	if (count <= 0) return '';
	// info 末尾换行不计为额外空行
	let end = text.length;
	if (end > 0 && text[end - 1] === '\n') end -= 1;
	let index = end;
	let found = 0;
	while (found < count && index > 0) {
		index = text.lastIndexOf('\n', index - 1);
		if (index === -1) return text;
		found += 1;
	}
	return text.slice(index + 1);
}

/**
 * 取字节缓冲前 count 字节。
 * @param buffer 输入字节
 * @param count 字节数
 * @returns 截取结果
 */
export function takeHeadBytes(buffer: Buffer, count: number): Buffer {
	return buffer.subarray(0, Math.max(0, count));
}

/**
 * 取字节缓冲后 count 字节。
 * @param buffer 输入字节
 * @param count 字节数
 * @returns 截取结果
 */
export function takeTailBytes(buffer: Buffer, count: number): Buffer {
	return count <= 0 ? buffer.subarray(buffer.length) : buffer.subarray(Math.max(0, buffer.length - count));
}
