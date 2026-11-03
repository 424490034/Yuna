/**
 * searchPathFilterCore 测试：排除 glob 对目录及其子项的过滤。
 */
import { filterPathsByExcludePatterns } from '../searchPathFilterCore';

describe('filterPathsByExcludePatterns', () => {
	it('目录模式同时排除目录自身与子项', () => {
		const paths = [
			'src/a.ts',
			'node_modules/fake/retry.ts',
			'src/dist/bundle.js',
			'D:/repo/node_modules/pkg/index.js',
			'D:/repo/src/ok.ts',
		];
		const out = filterPathsByExcludePatterns(paths, ['**/node_modules', '**/dist'], true);
		expect(out).toEqual(['src/a.ts', 'D:/repo/src/ok.ts']);
	});

	it('无排除模式时保持原顺序返回副本', () => {
		const paths = ['b.ts', 'a.ts'];
		const out = filterPathsByExcludePatterns(paths, [], true);
		expect(out).toEqual(['b.ts', 'a.ts']);
		expect(out).not.toBe(paths);
	});
});
