import { computeQuickDiff, QUICK_DIFF_MAX_LINES } from '../quickDiff';

/** 构造指定行数、内容全为给定值的文本 */
const buildLines = (count: number, value: string): string => Array.from({ length: count }, () => value).join('\n');

describe('computeQuickDiff', () => {
	it('两侧内容相同返回空列表', () => {
		expect(computeQuickDiff('a\nb\nc', 'a\nb\nc')).toEqual([]);
	});

	it('两侧内容均为空返回空列表', () => {
		expect(computeQuickDiff('', '')).toEqual([]);
	});

	it('中间一行替换为修改行', () => {
		expect(computeQuickDiff('a\nb\nc', 'a\nB\nc')).toEqual([
			{ kind: 'modified', originalLine: 2, modifiedLine: 2 },
		]);
	});

	it('插入一行标记为新增行', () => {
		expect(computeQuickDiff('a\nc', 'a\nb\nc')).toEqual([{ kind: 'added', modifiedLine: 2 }]);
	});

	it('删除一行标记为删除行并记录新文锚点', () => {
		expect(computeQuickDiff('a\nb\nc', 'a\nc')).toEqual([
			{ kind: 'deleted', originalLine: 2, modifiedLine: 2 },
		]);
	});

	it('原文为空时整文件视为新增行', () => {
		expect(computeQuickDiff('', 'x\ny')).toEqual([
			{ kind: 'added', modifiedLine: 1 },
			{ kind: 'added', modifiedLine: 2 },
		]);
	});

	it('当前内容为空时整文件视为删除行', () => {
		const changes = computeQuickDiff('x\ny', '');
		expect(changes).toHaveLength(2);
		expect(changes.every((change) => change.kind === 'deleted')).toBe(true);
		expect(changes.map((change) => change.originalLine)).toEqual([1, 2]);
	});

	it('一行替换为两行时同时产生修改行与新增行', () => {
		const changes = computeQuickDiff('a\nb\nc', 'a\nB1\nB2\nc');
		expect(changes).toHaveLength(2);
		expect(changes[0]).toEqual({ kind: 'modified', originalLine: 2, modifiedLine: 2 });
		expect(changes[1]).toEqual({ kind: 'added', modifiedLine: 3 });
	});

	it('尾换行差异不产生变更', () => {
		expect(computeQuickDiff('a\nb\n', 'a\nb')).toEqual([]);
		expect(computeQuickDiff('a\nb', 'a\nb\n')).toEqual([]);
	});

	it('CRLF 与 LF 混用按行归一后比较', () => {
		expect(computeQuickDiff('a\r\nb\r\n', 'a\nb')).toEqual([]);
	});

	it('超过行数上限返回单条整文件替换标记', () => {
		const original = buildLines(QUICK_DIFF_MAX_LINES + 1, 'x');
		const modified = buildLines(QUICK_DIFF_MAX_LINES + 1, 'y');
		const changes = computeQuickDiff(original, modified);
		expect(changes).toHaveLength(1);
		expect(changes[0]).toEqual({ kind: 'modified', originalLine: 1, modifiedLine: 1 });
	});

	it('大编辑距离在行数上限内同样退化为粗粒度标记', () => {
		const original = buildLines(QUICK_DIFF_MAX_LINES, 'x');
		const modified = buildLines(QUICK_DIFF_MAX_LINES, 'y');
		const changes = computeQuickDiff(original, modified);
		expect(changes).toHaveLength(1);
		expect(changes[0].kind).toBe('modified');
	});
});
