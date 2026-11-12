/**
 * explorerGlob 单测：排除 glob 匹配、取反顺序、祖先命中与列表解析。
 */

import {
	DEFAULT_AUTO_REVEAL_EXCLUDE,
	formatGlobList,
	isPathExcludedByGlobs,
	isPathOrAncestorExcluded,
	parseGlobList,
} from '../explorerGlob';

describe('isPathExcludedByGlobs', () => {
	it('**/ 前缀匹配任意层级目录', () => {
		expect(isPathExcludedByGlobs('.git', true, ['**/.git'])).toBe(true);
		expect(isPathExcludedByGlobs('packages/app/.git', true, ['**/.git'])).toBe(true);
		expect(isPathExcludedByGlobs('packages/app/.gitignore', false, ['**/.git'])).toBe(false);
	});

	it('裸模式按条目名匹配任意层级', () => {
		expect(isPathExcludedByGlobs('node_modules', true, ['node_modules'])).toBe(true);
		expect(isPathExcludedByGlobs('a/node_modules', true, ['node_modules'])).toBe(true);
	});

	it('含斜杠模式按相对路径匹配', () => {
		expect(isPathExcludedByGlobs('dist', true, ['dist/**'])).toBe(false);
		expect(isPathExcludedByGlobs('dist/a.js', false, ['dist/**'])).toBe(true);
		expect(isPathExcludedByGlobs('src/dist', true, ['dist/**'])).toBe(false);
	});

	it('目录专属模式不匹配文件', () => {
		expect(isPathExcludedByGlobs('logs', true, ['logs/'])).toBe(true);
		expect(isPathExcludedByGlobs('logs', false, ['logs/'])).toBe(false);
	});

	it('扩展名通配与枚举', () => {
		expect(isPathExcludedByGlobs('a/b/c.log', false, ['**/*.log'])).toBe(true);
		expect(isPathExcludedByGlobs('a/b/c.ts', false, ['**/*.{js,ts}'])).toBe(true);
		expect(isPathExcludedByGlobs('a/b/c.md', false, ['**/*.{js,ts}'])).toBe(false);
	});

	it('取反规则按顺序生效', () => {
		expect(isPathExcludedByGlobs('dist/keep.js', false, ['dist/**', '!dist/keep.js'])).toBe(false);
		expect(isPathExcludedByGlobs('dist/keep.js', false, ['!dist/keep.js', 'dist/**'])).toBe(true);
	});
});

describe('isPathOrAncestorExcluded', () => {
	it('祖先目录命中即排除', () => {
		expect(isPathOrAncestorExcluded('node_modules/pkg/index.js', DEFAULT_AUTO_REVEAL_EXCLUDE)).toBe(true);
		expect(isPathOrAncestorExcluded('packages/app/node_modules/pkg/index.js', DEFAULT_AUTO_REVEAL_EXCLUDE)).toBe(true);
		expect(isPathOrAncestorExcluded('src/app.ts', DEFAULT_AUTO_REVEAL_EXCLUDE)).toBe(false);
	});
});

describe('parseGlobList / formatGlobList', () => {
	it('忽略空行与注释并保持顺序', () => {
		expect(parseGlobList('  **/dist\n\n# comment\n**/*.log  ')).toEqual(['**/dist', '**/*.log']);
	});

	it('格式化后再解析可往返', () => {
		const list = ['**/out', '**/*.tmp'];
		expect(parseGlobList(formatGlobList(list))).toEqual(list);
	});
});
