/**
 * gitDecorate — 目录聚合 git 装饰纯函数测试。
 * 语义遵循 VS Code 文件装饰：删除不向父目录传播，目录色取字典序首个可传播后代。
 */

import { aggregateDirStatus, dirStatusOf, dirStatusTitleOf } from '../../../../../../agent-chat/src/explorer/gitDecorate';

describe('aggregateDirStatus', () => {
	test('空 pathStatus 返回空聚合', () => {
		expect(aggregateDirStatus({}).size).toBe(0);
	});

	test('文件状态沿祖先目录逐级传播', () => {
		const map = aggregateDirStatus({
			'src/a.ts': { xy: ' M', label: 'M' },
			'src/lib/b.ts': { xy: '??', label: 'U' },
		});
		expect(map.get('src')).toBe('M');
		expect(map.get('src/lib')).toBe('U');
	});

	test('删除状态不向父目录传播', () => {
		const map = aggregateDirStatus({
			'docs/c.md': { xy: ' D', label: 'D' },
		});
		expect(map.has('docs')).toBe(false);
	});

	test('目录色取字典序首个可传播后代（非最严重者）', () => {
		const map = aggregateDirStatus({
			'src/z.ts': { xy: ' M', label: 'M' },
			'src/a.ts': { xy: '??', label: 'U' },
		});
		// a.ts 字典序在前，未跟踪色胜出
		expect(map.get('src')).toBe('U');
	});

	test('删除项跳过后由剩余可传播后代决定目录色', () => {
		const map = aggregateDirStatus({
			'src/a.ts': { xy: ' D', label: 'D' },
			'src/b.ts': { xy: ' M', label: 'M' },
		});
		expect(map.get('src')).toBe('M');
	});

	test('冲突与重命名状态正常传播', () => {
		const map = aggregateDirStatus({
			'p/b': { xy: 'UU', label: 'C' },
			'q/a': { xy: 'R ', label: 'R' },
		});
		expect(map.get('p')).toBe('C');
		expect(map.get('q')).toBe('R');
	});

	test('根目录空键参与聚合（工作区根行着色）', () => {
		const map = aggregateDirStatus({
			'src/a.ts': { xy: ' M', label: 'M' },
		});
		expect(map.get('')).toBe('M');
	});
});

describe('dirStatusOf', () => {
	const aggregated = aggregateDirStatus({
		'src/a.ts': { xy: ' M', label: 'M' },
	});

	test('目录命中聚合标签', () => {
		expect(dirStatusOf(aggregated, 'src')).toBe('M');
	});

	test('无状态目录返回空串', () => {
		expect(dirStatusOf(aggregated, 'docs')).toBe('');
	});
});

describe('dirStatusTitleOf', () => {
	/** 状态字母 → 测试用名称映射 */
	const nameOf = (label: string) => `名-${label}`;
	/** 测试聚合产物：src 聚合为 U，docs 无状态 */
	const aggregated = aggregateDirStatus({
		'src/a.ts': { xy: '??', label: 'U' },
	});

	test('命中目录返回聚合状态名称', () => {
		expect(dirStatusTitleOf(aggregated, 'src', nameOf)).toBe('名-U');
	});

	test('无状态目录返回空串', () => {
		expect(dirStatusTitleOf(aggregated, 'docs', nameOf)).toBe('');
	});

	test('名称映射返回空串时透传空串', () => {
		expect(dirStatusTitleOf(aggregated, 'src', () => '')).toBe('');
	});
});
