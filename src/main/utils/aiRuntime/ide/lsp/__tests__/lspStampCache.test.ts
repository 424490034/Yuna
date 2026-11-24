/**
 * @jest-environment node
 */
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { LspStampCache, readFileStamp, stampKeyOf } from '../lspStampCache';

describe('readFileStamp', () => {
	it('返回 mtime 与 size，缺失路径返回 null', async () => {
		const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'lsp-stamp-'));
		try {
			const file = path.join(dir, 'a.txt');
			await fsp.writeFile(file, 'hello', 'utf8');
			const stamp = await readFileStamp(file);
			expect(stamp?.size).toBe(5);
			expect(typeof stamp?.mtimeMs).toBe('number');
			await expect(readFileStamp(path.join(dir, 'missing.txt'))).resolves.toBeNull();
		} finally {
			await fsp.rm(dir, { recursive: true, force: true });
		}
	});
});

describe('stampKeyOf', () => {
	it('null 为空串，有效指纹为 mtime:size', () => {
		expect(stampKeyOf(null)).toBe('');
		expect(stampKeyOf({ mtimeMs: 12, size: 3 })).toBe('12:3');
	});
});

describe('LspStampCache', () => {
	it('指纹一致时命中，指纹变化时失效', () => {
		const cache = new LspStampCache<string>(8);
		cache.set('a', '1:1', 'value');
		expect(cache.get('a', '1:1')).toBe('value');
		expect(cache.get('a', '2:1')).toBeUndefined();
		expect(cache.get('a', '1:1')).toBeUndefined();
	});

	it('超过容量时按 LRU 淘汰最久未使用项', () => {
		const cache = new LspStampCache<number>(2);
		cache.set('a', 'x', 1);
		cache.set('b', 'x', 2);
		expect(cache.get('a', 'x')).toBe(1);
		cache.set('c', 'x', 3);
		expect(cache.get('b', 'x')).toBeUndefined();
		expect(cache.get('a', 'x')).toBe(1);
		expect(cache.get('c', 'x')).toBe(3);
		expect(cache.size()).toBe(2);
	});

	it('删除后可重新写入（失败重试场景）', () => {
		const cache = new LspStampCache<string>(4);
		cache.set('a', 'x', 'old');
		cache.delete('a');
		expect(cache.get('a', 'x')).toBeUndefined();
		cache.set('a', 'x', 'retry');
		expect(cache.get('a', 'x')).toBe('retry');
	});
});
