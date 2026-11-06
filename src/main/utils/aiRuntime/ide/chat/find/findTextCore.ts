/**
 * findTextCore — find 级联的文本读取与字节级工具
 *
 * 文本读取统一口径：按 UTF-8 字节预算读取文本前缀，遇二进制
 * （前 8KB 含 NUL）或空文件返回 null；截断时回退到最后一个完整换行。
 */

import fs from 'node:fs/promises';

/** 二进制探测窗口（字节） */
const BINARY_PROBE_BYTES = 8_192;

/** 文本前缀读取结果 */
export interface TextPrefix {
	/** 解码文本 */
	text: string;
	/** 实际读取字节数 */
	bytes: number;
	/** 是否因上限截断 */
	truncated: boolean;
}

/** 取前 count 个码点（不切断代理对） */
export function takeChars(text: string, count: number): string {
	let end = 0;
	let taken = 0;
	for (const char of text) {
		if (taken === count) {
			break;
		}
		end += char.length;
		taken += 1;
	}
	return text.slice(0, end);
}

/** 正则转义（字面量关键词参与交替匹配） */
export function escapeRegexLiteral(value: string): string {
	return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * 读取文件前缀（按字节上限）：
 * 二进制/空文件返回 null；截断时回退到最后一个完整换行。
 */
export async function readTextPrefix(args: {
	/** 绝对路径 */
	absPath: string;
	/** 字节上限 */
	maxBytes: number;
}): Promise<TextPrefix | null> {
	let handle: fs.FileHandle | null = null;
	try {
		handle = await fs.open(args.absPath, 'r');
		const buffer = Buffer.alloc(args.maxBytes);
		const { bytesRead } = await handle.read(buffer, 0, args.maxBytes, 0);
		if (bytesRead === 0) {
			return null;
		}
		const sliced = buffer.subarray(0, bytesRead);
		if (sliced.subarray(0, Math.min(bytesRead, BINARY_PROBE_BYTES)).includes(0)) {
			return null;
		}
		let body = sliced;
		const truncated = bytesRead >= args.maxBytes;
		if (truncated) {
			const newlineAt = sliced.lastIndexOf(0x0a);
			if (newlineAt > 0) {
				body = sliced.subarray(0, newlineAt + 1);
			}
		}
		const text = new TextDecoder().decode(body);
		if (text.split('\n').every((line) => line.trim().length === 0)) {
			return null;
		}
		return { text, bytes: body.length, truncated };
	} catch {
		return null;
	} finally {
		await handle?.close().catch(() => undefined);
	}
}

