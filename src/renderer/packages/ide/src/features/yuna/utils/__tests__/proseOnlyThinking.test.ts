/**
 * 思考正文「仅 prose」提取测试：
 * 覆盖围栏代码、纯 JSON、工具输出块、过长表格的剔除，以及自然语言与行内代码的保留、空结果回退。
 */
import { extractProseOnlyThinking } from '../../../../../../agent-chat/src/utils/proseOnlyThinking';

/** 拼装 markdown 长表格 */
function buildTable(dataRows: number): string {
	const header = '| 项目 | 说明 |';
	const separator = '| --- | --- |';
	const rows = Array.from({ length: dataRows }, (_, index) => `| 行${index} | 数据${index} |`);
	return [header, separator, ...rows].join('\n');
}

describe('extractProseOnlyThinking', () => {
	it('剔除围栏代码块并保留自然语言与行内代码', () => {
		const input = '先确认 `foo()` 的作用。\n\n```ts\nconst x = 1;\n```\n\n再决定下一步。';
		expect(extractProseOnlyThinking(input)).toBe('先确认 `foo()` 的作用。\n\n再决定下一步。');
	});

	it('剔除纯 JSON 数据块', () => {
		const input = '第一段说明。\n\n{"tool":"read","ok":true}\n\n收尾说明。';
		expect(extractProseOnlyThinking(input)).toBe('第一段说明。\n\n收尾说明。');
	});

	it('剔除工具输出块（diff 机器输出）', () => {
		const diff = [
			'diff --git a/x.ts b/x.ts',
			'--- a/x.ts',
			'+++ b/x.ts',
			'@@ -1 +1 @@',
			'-old line',
			'+new line',
		].join('\n');
		const input = `先看改动。\n\n${diff}\n\n结论如下。`;
		expect(extractProseOnlyThinking(input)).toBe('先看改动。\n\n结论如下。');
	});

	it('剔除过长表格', () => {
		const input = `先看整体。\n\n${buildTable(9)}\n\n再看结论。`;
		expect(extractProseOnlyThinking(input)).toBe('先看整体。\n\n再看结论。');
	});

	it('保留未超过阈值的短表格', () => {
		const input = `说明如下。\n\n${buildTable(2)}`;
		expect(extractProseOnlyThinking(input)).toBe(input);
	});

	it('提取为空时回退原文', () => {
		const input = '```json\n{"a":1}\n```';
		expect(extractProseOnlyThinking(input)).toBe(input);
	});

	it('空输入原样返回', () => {
		expect(extractProseOnlyThinking('')).toBe('');
		expect(extractProseOnlyThinking('   ')).toBe('   ');
	});
});
