/**
 * grep 结果分组纯函数测试：文件分组顺序、匹配计数、上下文/跨度、折叠阈值与单文件/空结果。
 */
import type { ActivityResultLine } from '../../../../../../agent-chat/src/utils/agentChatSegments';
import {
	GREP_FILE_COLLAPSE_LIMIT,
	GREP_LINE_COLLAPSE_LIMIT,
	groupGrepResultLines,
	selectVisibleGrepGroups,
	selectVisibleGrepLines,
} from '../../../../../../agent-chat/src/utils/grepResultGrouping';

/** 把原始文本行转为结果行 */
function makeLines(values: readonly string[]): ActivityResultLine[] {
	return values.map((text) => ({ text }));
}

describe('groupGrepResultLines', () => {
	it('按文件头分组并统计匹配数，保持文件出现顺序', () => {
		const groups = groupGrepResultLines(
			makeLines([
				'# src/',
				'## b.ts (2 matches)',
				'*3|const b = 1;',
				' 4|context',
				'*8|const b = 2;',
				'## a.ts (1 match)',
				'*1|const a = 0;',
			]),
		);

		expect(groups.map((group) => group.path)).toEqual(['src/b.ts', 'src/a.ts']);
		expect(groups.map((group) => group.matchCount)).toEqual([2, 1]);
		expect(groups[0]!.lines.map((line) => line.kind)).toEqual(['match', 'context', 'match']);
		expect(groups[0]!.lines.map((line) => line.lineNo)).toEqual([3, 4, 8]);
		expect(groups[0]!.displayName).toBe('b.ts');
	});

	it('支持嵌套目录头，并保留跨行跨度与不连续分隔', () => {
		const groups = groupGrepResultLines(
			makeLines([
				'# src/',
				'## util/',
				'### a.ts (2 matches)',
				'*10|one (+2)',
				' 11|two',
				' 12|three',
				'...',
				'*20|far',
			]),
		);

		expect(groups).toHaveLength(1);
		expect(groups[0]!.path).toBe('src/util/a.ts');
		expect(groups[0]!.matchCount).toBe(2);
		expect(groups[0]!.lines.map((line) => line.kind)).toEqual([
			'match',
			'context',
			'context',
			'gap',
			'match',
		]);
		expect(groups[0]!.lines[0]!.span).toBe(2);
		expect(groups[0]!.lines[0]!.matchIndex).toBe(0);
		expect(groups[0]!.lines[4]!.matchIndex).toBe(1);
	});

	it('旧 path:line:content 行按 filePath 分组', () => {
		const groups = groupGrepResultLines([
			{ text: 'src/a.ts:3:const a = 1;', filePath: 'src/a.ts', lineNo: 3, matchText: 'const a = 1;' },
			{ text: 'src/b.ts:9:const b = 2;', filePath: 'src/b.ts', lineNo: 9, matchText: 'const b = 2;' },
		]);

		expect(groups.map((group) => group.path)).toEqual(['src/a.ts', 'src/b.ts']);
		expect(groups.map((group) => group.matchCount)).toEqual([1, 1]);
		expect(groups[0]!.lines[0]!.text).toBe('const a = 1;');
	});

	it('单文件无文件头时回落到合成组', () => {
		const groups = groupGrepResultLines(makeLines(['*1|a', ' 2|context']));

		expect(groups).toHaveLength(1);
		expect(groups[0]!.path).toBe('');
		expect(groups[0]!.displayName).toBe('');
		expect(groups[0]!.matchCount).toBe(1);
		expect(groups[0]!.lines.map((line) => line.kind)).toEqual(['match', 'context']);
	});

	it('空行输入返回空分组', () => {
		expect(groupGrepResultLines([])).toEqual([]);
	});
});

describe('selectVisibleGrepGroups', () => {
	/** 构造指定数量、每个文件一条匹配的分组 */
	function makeGroups(count: number) {
		return Array.from({ length: count }, (_, index) => ({
			path: `src/f${index}.ts`,
			displayName: `f${index}.ts`,
			matchCount: 2,
			lines: [
				{ kind: 'match' as const, lineNo: 1, text: 'a', span: 0, matchIndex: index * 2 },
				{ kind: 'match' as const, lineNo: 2, text: 'b', span: 0, matchIndex: index * 2 + 1 },
			],
		}));
	}

	it('折叠时只保留前 2 个文件并统计隐藏匹配', () => {
		const view = selectVisibleGrepGroups(makeGroups(3), false);

		expect(view.visibleGroups).toHaveLength(GREP_FILE_COLLAPSE_LIMIT);
		expect(view.hiddenFileCount).toBe(1);
		expect(view.hiddenMatchCount).toBe(2);
	});

	it('展开后返回全部文件且无隐藏统计', () => {
		const view = selectVisibleGrepGroups(makeGroups(3), true);

		expect(view.visibleGroups).toHaveLength(3);
		expect(view.hiddenFileCount).toBe(0);
		expect(view.hiddenMatchCount).toBe(0);
	});
});

describe('selectVisibleGrepLines', () => {
	/** 构造指定数量匹配行的单文件分组 */
	function makeGroup(matchCount: number) {
		return {
			path: 'src/a.ts',
			displayName: 'a.ts',
			matchCount,
			lines: Array.from({ length: matchCount }, (_, index) => ({
				kind: 'match' as const,
				lineNo: index + 1,
				text: `line-${index + 1}`,
				span: 0,
				matchIndex: index,
			})),
		};
	}

	it('折叠时只保留前 12 行并统计隐藏匹配', () => {
		const view = selectVisibleGrepLines(makeGroup(15), false);

		expect(view.visibleLines).toHaveLength(GREP_LINE_COLLAPSE_LIMIT);
		expect(view.hiddenMatchCount).toBe(3);
		expect(view.hiddenLineCount).toBe(3);
	});

	it('展开后返回全部行且无隐藏统计', () => {
		const view = selectVisibleGrepLines(makeGroup(15), true);

		expect(view.visibleLines).toHaveLength(15);
		expect(view.hiddenMatchCount).toBe(0);
		expect(view.hiddenLineCount).toBe(0);
	});
});
