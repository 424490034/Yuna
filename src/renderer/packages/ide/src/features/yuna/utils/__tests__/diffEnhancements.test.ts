/**
 * diff 展示增强纯函数测试：行内逐词差异、上下文折叠与增删统计。
 */
import {
	computeDiffWordHighlights,
	computeIntraLineDiff,
	countDiffStatsFromKinds,
	foldDiffContext,
	type DiffWordSegment,
} from '../../../../../../agent-chat/src/utils/diffEnhancements';
import type { UnifiedDiffLineKind } from '../../../../../../agent-chat/src/utils/unifiedDiffLines';

/**
 * 按片段种类还原某一侧文本。
 * @param segments 扁平片段
 * @param side 目标侧（等于 equal 或指定增删侧）
 * @returns 还原后的文本
 */
function projectSide(segments: readonly DiffWordSegment[], side: 'add' | 'del'): string {
	return segments
		.filter((segment) => segment.kind === 'equal' || segment.kind === side)
		.map((segment) => segment.text)
		.join('');
}

describe('computeIntraLineDiff', () => {
	it('完全相同的行输出单个 equal 片段', () => {
		expect(computeIntraLineDiff('same line', 'same line')).toEqual([
			{ kind: 'equal', text: 'same line' },
		]);
	});

	it('仅数字变化时只标记变化 token', () => {
		expect(computeIntraLineDiff('const a = 1;', 'const a = 2;')).toEqual([
			{ kind: 'equal', text: 'const a = ' },
			{ kind: 'del', text: '1' },
			{ kind: 'add', text: '2' },
			{ kind: 'equal', text: ';' },
		]);
	});

	it('两侧片段可分别还原原文', () => {
		const oldLine = 'if (a && b) { return foo(x, y); }';
		const newLine = 'if (a || b) { return bar(x, z); }';
		const segments = computeIntraLineDiff(oldLine, newLine);
		expect(projectSide(segments, 'del')).toBe(oldLine);
		expect(projectSide(segments, 'add')).toBe(newLine);
	});

	it('空旧行与空新行分别退化为纯新增/纯删除', () => {
		expect(computeIntraLineDiff('', 'added')).toEqual([{ kind: 'add', text: 'added' }]);
		expect(computeIntraLineDiff('removed', '')).toEqual([{ kind: 'del', text: 'removed' }]);
	});

	it('中间段过大时跳过 LCS，仍能完整还原两侧', () => {
		const oldLine = Array.from({ length: 300 }, (_, i) => `old${i}`).join(' ');
		const newLine = Array.from({ length: 300 }, (_, i) => `new${i}`).join(' ');
		const segments = computeIntraLineDiff(oldLine, newLine);
		expect(segments.map((segment) => segment.kind)).toEqual(['del', 'add']);
		expect(projectSide(segments, 'del')).toBe(oldLine);
		expect(projectSide(segments, 'add')).toBe(newLine);
	});
});

describe('computeDiffWordHighlights', () => {
	it('为成对的删除/新增行生成对应侧逐词片段', () => {
		const lines = ['@@ -1 +1 @@', '-const value = 1;', '+const value = 2;'];
		const kinds: UnifiedDiffLineKind[] = ['hunk', 'del', 'add'];
		const highlights = computeDiffWordHighlights(lines, kinds);
		expect(highlights.get(1)).toEqual([
			{ kind: 'equal', text: 'const value = ' },
			{ kind: 'del', text: '1' },
			{ kind: 'equal', text: ';' },
		]);
		expect(highlights.get(2)).toEqual([
			{ kind: 'equal', text: 'const value = ' },
			{ kind: 'add', text: '2' },
			{ kind: 'equal', text: ';' },
		]);
	});

	it('未配对的增删行不产生高亮条目', () => {
		const lines = ['-lonely delete', '+lonely add', '+extra add'];
		const kinds: UnifiedDiffLineKind[] = ['del', 'add', 'add'];
		const highlights = computeDiffWordHighlights(lines, kinds);
		expect(highlights.has(0)).toBe(true);
		expect(highlights.has(1)).toBe(true);
		expect(highlights.has(2)).toBe(false);
	});

	it('上下文行不参与配对', () => {
		const lines = ['-old', ' context', '+new'];
		const kinds: UnifiedDiffLineKind[] = ['del', 'context', 'add'];
		expect(computeDiffWordHighlights(lines, kinds).size).toBe(0);
	});
});

describe('foldDiffContext', () => {
	const contextLines = Array.from({ length: 10 }, (_, i) => ` line ${i}`);

	it('长段上下文保留首尾，中间折叠为一行占位', () => {
		expect(foldDiffContext(contextLines, 3)).toEqual([
			{ type: 'line', index: 0, text: ' line 0', kind: 'context' },
			{ type: 'line', index: 1, text: ' line 1', kind: 'context' },
			{ type: 'line', index: 2, text: ' line 2', kind: 'context' },
			{ type: 'fold', startIndex: 3, endIndex: 7, count: 4 },
			{ type: 'line', index: 7, text: ' line 7', kind: 'context' },
			{ type: 'line', index: 8, text: ' line 8', kind: 'context' },
			{ type: 'line', index: 9, text: ' line 9', kind: 'context' },
		]);
	});

	it('不超过首尾保留总数的上下文段保持原样', () => {
		const rows = foldDiffContext(contextLines.slice(0, 6), 3);
		expect(rows.every((row) => row.type === 'line')).toBe(true);
		expect(rows).toHaveLength(6);
	});

	it('变更行不会被折叠', () => {
		const lines = ['ctx a', 'ctx b', '-old', '+new'];
		const kinds: UnifiedDiffLineKind[] = ['context', 'context', 'del', 'add'];
		const rows = foldDiffContext(lines, 0, kinds);
		const kindsInRows: UnifiedDiffLineKind[] = [];
		for (const row of rows) {
			if (row.type === 'line') {
				kindsInRows.push(row.kind);
			}
		}
		expect(kindsInRows).toContain('del');
		expect(kindsInRows).toContain('add');
	});

	it('maxUnchanged 为 0 时整段上下文都折叠', () => {
		expect(foldDiffContext(contextLines, 0)).toEqual([
			{ type: 'fold', startIndex: 0, endIndex: 10, count: 10 },
		]);
	});

	it('尊重传入的预分类结果', () => {
		const lines = ['+looks-like-add'];
		const kinds: UnifiedDiffLineKind[] = ['context'];
		expect(foldDiffContext(lines, 3, kinds)).toEqual([
			{ type: 'line', index: 0, text: '+looks-like-add', kind: 'context' },
		]);
	});
});

describe('countDiffStatsFromKinds', () => {
	it('统计新增与删除行数，忽略其他分类', () => {
		const kinds: UnifiedDiffLineKind[] = ['add', 'add', 'del', 'context', 'meta', 'hunk'];
		expect(countDiffStatsFromKinds(kinds)).toEqual({ additions: 2, deletions: 1 });
	});

	it('无增删时返回 0', () => {
		expect(countDiffStatsFromKinds(['context', 'meta'])).toEqual({ additions: 0, deletions: 0 });
	});
});
