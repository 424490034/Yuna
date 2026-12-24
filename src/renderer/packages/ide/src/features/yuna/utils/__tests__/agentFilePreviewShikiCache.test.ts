/**
 * Shiki 行级高亮缓存与行数上限测试：同键命中不重复高亮，超上限尾部降级为纯文本。
 */
import type { Highlighter } from 'shiki';
import {
	AGENT_FILE_PREVIEW_SHIKI_MAX_LINES,
	computeAgentFilePreviewLineHtmls,
	shikiLineToInlineHtml,
} from '../../../../../../agent-chat/src/utils/agentFilePreviewShiki';
import type { AgentFilePreviewRow } from '../../../../../../agent-chat/src/utils/agentFilePreviewDiff';

/** 构造只统计调用次数的高亮器桩，用于验证缓存与上限，不涉及真实语法着色 */
function createCountingHighlighter(): { highlighter: Highlighter; calls: () => number } {
	let count = 0;
	const stub = {
		codeToHtml: (text: string): string => {
			count += 1;
			return `<span>${text}</span>`;
		},
	};
	return { highlighter: stub as unknown as Highlighter, calls: () => count };
}

/** 构造行预览数据 */
function makeRow(text: string): AgentFilePreviewRow {
	return {
		kind: 'context',
		text,
		oldLineNo: null,
		newLineNo: null,
		anchorLine: null,
		tokens: [],
		hunkId: null,
		isHunkStart: false,
	};
}

describe('shikiLineToInlineHtml 缓存', () => {
	it('相同行同主题重复调用只高亮一次', () => {
		const { highlighter, calls } = createCountingHighlighter();
		const first = shikiLineToInlineHtml(highlighter, 'const cachedLineUnique = 1;', 'typescript', 'dark');
		const second = shikiLineToInlineHtml(highlighter, 'const cachedLineUnique = 1;', 'typescript', 'dark');
		expect(second).toBe(first);
		expect(calls()).toBe(1);
	});

	it('主题不同视为不同缓存键', () => {
		const { highlighter, calls } = createCountingHighlighter();
		shikiLineToInlineHtml(highlighter, 'const themeSensitive = 1;', 'typescript', 'dark');
		shikiLineToInlineHtml(highlighter, 'const themeSensitive = 1;', 'typescript', 'light');
		expect(calls()).toBe(2);
	});
});

describe('computeAgentFilePreviewLineHtmls 行数上限', () => {
	it('超过上限的尾部降级为纯文本且返回等长数组', () => {
		const { highlighter, calls } = createCountingHighlighter();
		const rows = Array.from({ length: AGENT_FILE_PREVIEW_SHIKI_MAX_LINES + 3 }, (_, index) =>
			makeRow(`cap-line-${index}`)
		);
		const htmls = computeAgentFilePreviewLineHtmls(highlighter, 'typescript', rows, 'dark');
		expect(htmls).toHaveLength(rows.length);
		expect(calls()).toBe(AGENT_FILE_PREVIEW_SHIKI_MAX_LINES);
		expect(htmls[AGENT_FILE_PREVIEW_SHIKI_MAX_LINES]).toBe(
			`cap-line-${AGENT_FILE_PREVIEW_SHIKI_MAX_LINES}`
		);
	});
});
