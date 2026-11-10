import { buildHashlineEditWarnings, parseHashlinePutRanges } from '../hashlineEditWarningsCore';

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
