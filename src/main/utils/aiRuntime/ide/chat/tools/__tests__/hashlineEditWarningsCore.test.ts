import {
	buildHashlineEditFailureHints,
	buildHashlineEditWarnings,
	parseHashlinePutRanges,
} from '../hashlineEditWarningsCore';

describe('parseHashlinePutRanges', () => {
	it('解析 PUT N.=M: 与 body 行（剥离前导 +）', () => {
		const ranges = parseHashlinePutRanges(
			['[a.md#A1B2]', 'PUT 2.=4:', '+two', '+three', '[b.md#C3D4]', 'PUT >5:', '+six'].join('\n'),
		);
		expect(ranges).toEqual([{ start: 2, end: 4, bodyLines: ['two', 'three'] }]);
	});

	it('忽略 PUT <N / >N / N* 与无 body 的范围', () => {
		const ranges = parseHashlinePutRanges(
			['[a.md#A1B2]', 'PUT <1:', '+head', 'PUT 3*:', '+block', 'PUT 5.=5:'].join('\n'),
		);
		expect(ranges).toEqual([{ start: 5, end: 5, bodyLines: [] }]);
	});
});

describe('buildHashlineEditWarnings', () => {
	it('body 行数少于范围行数时给出省略保留行告警', () => {
		const warnings = buildHashlineEditWarnings({
			input: ['[a.md#A1B2]', 'PUT 2.=4:', '+only one'].join('\n'),
			filePath: 'a.md',
		});
		expect(warnings.some((w) => w.includes('replaced 3 line(s) with 1 line(s)'))).toBe(true);
		expect(warnings.some((w) => w.includes('PUT >2:'))).toBe(true);
	});

	it('body 行数等于范围行数时不告警', () => {
		const warnings = buildHashlineEditWarnings({
			input: ['[a.ts#A1B2]', 'PUT 2.=3:', '+two', '+three'].join('\n'),
			filePath: 'a.ts',
		});
		expect(warnings).toEqual([]);
	});

	it('Markdown 范围切入 fenced code block 内部时告警', () => {
		const preText = ['# Title', '```ts', 'const a = 1;', '```'].join('\n');
		const warnings = buildHashlineEditWarnings({
			input: ['[a.md#A1B2]', 'PUT 3.=3:', '+const b = 2;'].join('\n'),
			filePath: 'a.md',
			preText,
		});
		expect(warnings.some((w) => w.includes('fenced code block'))).toBe(true);
	});

	it('Markdown 范围跨越标题边界时告警', () => {
		const preText = ['# A', 'text', '## B', 'more'].join('\n');
		const warnings = buildHashlineEditWarnings({
			input: ['[a.md#A1B2]', 'PUT 1.=4:', '+# A', '+text', '+## B', '+more'].join('\n'),
			filePath: 'a.md',
			preText,
		});
		expect(warnings.some((w) => w.includes('heading boundary'))).toBe(true);
	});

	it('非 Markdown 文件不做结构告警', () => {
		const warnings = buildHashlineEditWarnings({
			input: ['[a.ts#A1B2]', 'PUT 1.=1:', '+const a = 1;'].join('\n'),
			filePath: 'a.ts',
			preText: '# not markdown\n```',
		});
		expect(warnings).toEqual([]);
	});
});

describe('buildHashlineEditFailureHints', () => {
	it('stale_tag 返回重新读取并重试的提示', () => {
		const hints = buildHashlineEditFailureHints('error: [errorKind=stale_tag] section tag mismatch');
		expect(hints).toHaveLength(1);
		expect(hints[0]).toContain('re-read');
		expect(hints[0]).toContain('retry');
	});

	it('no_match 返回先展示锚点行的提示', () => {
		const hints = buildHashlineEditFailureHints(
			'error: [errorKind=no_match] anchor line 9 was never shown to you',
		);
		expect(hints[0]).toContain('re-read the target lines');
	});

	it('out_of_range 返回按当前行数调整范围的提示', () => {
		const hints = buildHashlineEditFailureHints(
			'error: [errorKind: out_of_range] Range end 12 is outside a.ts (8 lines)',
		);
		expect(hints[0]).toContain('line count');
	});

	it('无结构化分类时按正文关键词兜底', () => {
		const hints = buildHashlineEditFailureHints('The file changed while the edit was being prepared');
		expect(hints[0]).toContain('file changed');
	});

	it('已有等价 Hint 时不重复追加', () => {
		const hints = buildHashlineEditFailureHints(
			'error: [errorKind=stale_tag] stale\nHint: the file changed since its tag was read; re-read it and retry.',
		);
		expect(hints).toEqual([]);
	});

	it('空文本或无关文本不产生提示', () => {
		expect(buildHashlineEditFailureHints('   ')).toEqual([]);
		expect(buildHashlineEditFailureHints('error: permission denied')).toEqual([]);
	});
});
