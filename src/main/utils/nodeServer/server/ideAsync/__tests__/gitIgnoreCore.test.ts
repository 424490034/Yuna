/**
 * gitIgnoreCore 单测：check-ignore 输出解析与路径分批。
 */

import { CHECK_IGNORE_BATCH_SIZE, chunkPaths, parseCheckIgnoreZ } from '../gitIgnoreCore';
import { EXPLORER_EXCLUDED_NAMES } from '../workspaceGuardCore';

describe('parseCheckIgnoreZ', () => {
	it('按 NUL 拆分并过滤空段', () => {
		expect(parseCheckIgnoreZ('a.txt\0dir/b.js\0')).toEqual(['a.txt', 'dir/b.js']);
		expect(parseCheckIgnoreZ('\0\0')).toEqual([]);
	});

	it('保留含空格与中文的路径', () => {
		expect(parseCheckIgnoreZ('a b/c.txt\0中文.js\0')).toEqual(['a b/c.txt', '中文.js']);
	});
});

describe('chunkPaths', () => {
	it('按批次上限切分', () => {
		const items = Array.from({ length: 5 }, (_, i) => `f${i}`);
		expect(chunkPaths(items, 2)).toEqual([['f0', 'f1'], ['f2', 'f3'], ['f4']]);
	});

	it('空数组返回空批次；非法上限按 1 处理', () => {
		expect(chunkPaths([], 10)).toEqual([]);
		expect(chunkPaths(['a', 'b'], 0)).toEqual([['a'], ['b']]);
	});

	it('默认批次上限为正数', () => {
		expect(CHECK_IGNORE_BATCH_SIZE).toBeGreaterThan(0);
	});
});

describe('EXPLORER_EXCLUDED_NAMES', () => {
	it('仅隐藏仓库/系统元数据，保留依赖与构建目录', () => {
		expect(EXPLORER_EXCLUDED_NAMES.has('.git')).toBe(true);
		expect(EXPLORER_EXCLUDED_NAMES.has('.svn')).toBe(true);
		expect(EXPLORER_EXCLUDED_NAMES.has('.hg')).toBe(true);
		expect(EXPLORER_EXCLUDED_NAMES.has('.DS_Store')).toBe(true);
		expect(EXPLORER_EXCLUDED_NAMES.has('Thumbs.db')).toBe(true);
		expect(EXPLORER_EXCLUDED_NAMES.has('node_modules')).toBe(false);
		expect(EXPLORER_EXCLUDED_NAMES.has('dist')).toBe(false);
		expect(EXPLORER_EXCLUDED_NAMES.has('.yuna')).toBe(false);
	});
});
