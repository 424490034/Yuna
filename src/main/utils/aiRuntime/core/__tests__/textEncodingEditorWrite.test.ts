/**
 * textEncoding 编辑器写盘测试 — 异步原子写保留编码/BOM、行尾归一化、失败清理与回滚。
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import iconv from 'iconv-lite';

// info 原子替换改为真实 rename（默认）或一次性失败（回滚用例），聚焦被测函数的临时文件清理与错误传播
jest.mock('../atomicFile', () => {
	const realFs = jest.requireActual('node:fs/promises') as typeof import('node:fs/promises');
	return {
		replacePathAtomically: jest.fn(async (sourcePath: string, targetPath: string) => {
			await realFs.rename(sourcePath, targetPath);
		}),
	};
});

import { replacePathAtomically } from '../atomicFile';
import {
	normalizeLineEndings,
	writeTextFileAtomic,
} from '../textEncoding';

/** 原子替换 mock（断言与失败注入） */
const mockedReplace = replacePathAtomically as unknown as jest.Mock;

/** 临时根目录 */
let root = '';

beforeEach(async () => {
	mockedReplace.mockClear();
	root = await fs.mkdtemp(path.join(os.tmpdir(), 'text-encoding-editor-'));
});

afterEach(async () => {
	await fs.rm(root, { recursive: true, force: true });
});

describe('normalizeLineEndings', () => {
	it('CRLF：将 LF 归一为 CRLF 且不重复加回车', () => {
		expect(normalizeLineEndings('a\nb\r\nc', 'CRLF')).toBe('a\r\nb\r\nc');
	});

	it('LF：将 CRLF 归一为 LF', () => {
		expect(normalizeLineEndings('a\r\nb', 'LF')).toBe('a\nb');
	});

	it('mixed/none/未指定：原样返回', () => {
		expect(normalizeLineEndings('a\r\nb\nc', 'mixed')).toBe('a\r\nb\nc');
		expect(normalizeLineEndings('abc', 'none')).toBe('abc');
		expect(normalizeLineEndings('a\r\nb', undefined)).toBe('a\r\nb');
	});
});

describe('writeTextFileAtomic', () => {
	it('按指定编码落盘并回传磁盘 size/mtime', async () => {
		const file = path.join(root, 'gbk.txt');
		const result = await writeTextFileAtomic(file, '第一行\r\n第二行', 'gb18030');
		const buf = await fs.readFile(file);
		expect(iconv.decode(buf, 'gb18030')).toBe('第一行\r\n第二行');
		expect(result.size).toBe(buf.byteLength);
		expect(result.mtimeMs).toBeGreaterThan(0);
	});

	it('保留 UTF-8 BOM', async () => {
		const file = path.join(root, 'bom.txt');
		await writeTextFileAtomic(file, 'hello', 'utf8-bom');
		const buf = await fs.readFile(file);
		expect([...buf.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
		expect(buf.subarray(3).toString('utf8')).toBe('hello');
	});

	it('原子替换失败时清理临时文件并保留原内容（回滚）', async () => {
		const file = path.join(root, 'keep.txt');
		await fs.writeFile(file, 'old-content');
		mockedReplace.mockRejectedValueOnce(new Error('rename-failed'));
		await expect(writeTextFileAtomic(file, 'new-content', 'utf8')).rejects.toThrow('rename-failed');
		await expect(fs.readFile(file, 'utf8')).resolves.toBe('old-content');
		const leftovers = (await fs.readdir(root)).filter((name) => name.includes('.tmp-'));
		expect(leftovers).toEqual([]);
	});
});
