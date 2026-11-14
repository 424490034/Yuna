/**
 * diffHunks 纯函数单测：unified diff 解析、LineChange 推导、选区计算与工作区内容重建。
 */
import {
	parseDiffHunks,
	buildLineChanges,
	hunkSelection,
	selectedLinesSelection,
	rebuildModifiedContent,
} from '../diffHunks';

/** 标准 diff 样例：文件头 + 两个 hunk（修改块与新增块） */
const SAMPLE_DIFF = [
	'diff --git a/a.txt b/a.txt',
	'index 111..222 100644',
	'--- a/a.txt',
	'+++ b/a.txt',
	'@@ -1,4 +1,4 @@',
	' line1',
	'-old line2',
	'+new line2',
	' line3',
	' line4',
	'@@ -10,3 +10,5 @@',
	' line10',
	'+inserted',
	'+inserted2',
	' line11',
].join('\n');

describe('parseDiffHunks', () => {
	it('解析 hunk 头行号与配额', () => {
		const r = parseDiffHunks(SAMPLE_DIFF);
		expect(r.hunks).toHaveLength(2);
		expect(r.hunks[0]).toMatchObject({ oldStart: 1, oldLines: 4, newStart: 1, newLines: 4 });
		expect(r.hunks[1]).toMatchObject({ oldStart: 10, oldLines: 3, newStart: 10, newLines: 5 });
	});

	it('解析 hunk 内行前缀与两侧行号', () => {
		const r = parseDiffHunks(SAMPLE_DIFF);
		const lines = r.hunks[0]!.lines;
		expect(lines[0]).toMatchObject({ kind: ' ', oldLineNo: 1, newLineNo: 1 });
		expect(lines[1]).toMatchObject({ kind: '-', oldLineNo: 2, newLineNo: null });
		expect(lines[2]).toMatchObject({ kind: '+', oldLineNo: null, newLineNo: 2 });
		// 第二个 hunk 首行行号延续各自 @@ 头
		expect(r.hunks[1]!.lines[0]).toMatchObject({ kind: ' ', oldLineNo: 10, newLineNo: 10 });
	});

	it('忽略 \\ No newline 标记与 hunk 外 meta 行', () => {
		const d = ['diff --git a/x b/x', '@@ -1,2 +1,2 @@', ' a', '\\ No newline at end of file', '+b'].join('\n');
		const r = parseDiffHunks(d);
		expect(r.hunks[0]!.lines).toHaveLength(2);
	});
});

describe('buildLineChanges', () => {
	it('修改块推导为 original/mod 变更（同块聚合）', () => {
		const r = parseDiffHunks(SAMPLE_DIFF);
		const changes = buildLineChanges(r.hunks);
		// 第一个 hunk：old2→new2 修改块；第二个 hunk：纯插入块
		expect(changes[0]).toEqual({ originalStart: 2, originalLength: 1, modifiedStart: 2, modifiedLength: 1 });
		expect(changes[1]).toEqual({ originalStart: 11, originalLength: 0, modifiedStart: 11, modifiedLength: 2 });
	});

	it('上下文行中断聚合块', () => {
		const d = ['@@ -1,5 +1,5 @@', '-a', '+a2', ' ctx', '-b', '+b2'].join('\n');
		const changes = buildLineChanges(parseDiffHunks(d).hunks);
		expect(changes).toEqual([
			{ originalStart: 1, originalLength: 1, modifiedStart: 1, modifiedLength: 1 },
			{ originalStart: 3, originalLength: 1, modifiedStart: 3, modifiedLength: 1 },
		]);
	});
});

describe('hunkSelection / selectedLinesSelection', () => {
	it('hunk 选区取 modified 侧首末行号', () => {
		const r = parseDiffHunks(SAMPLE_DIFF);
		expect(hunkSelection(r.hunks[0]!)).toEqual({ start: 1, end: 4 });
		expect(hunkSelection(r.hunks[1]!)).toEqual({ start: 10, end: 13 });
	});

	it('所选行选区取最小最大行号', () => {
		const r = parseDiffHunks(SAMPLE_DIFF);
		const picks = r.hunks[1]!.lines.filter((l) => l.kind === '+');
		expect(selectedLinesSelection(picks)).toEqual({ start: 11, end: 12 });
	});
});

describe('rebuildModifiedContent', () => {
	it('按 hunk 替换区间重建工作区全文', () => {
		const original = ['line1', 'old line2', 'line3', 'line4', 'line5'].join('\n') + '\n';
		const parsed = parseDiffHunks(['@@ -2 +2 @@', '-old line2', '+new line2'].join('\n'));
		expect(rebuildModifiedContent(original, parsed)).toBe(['line1', 'new line2', 'line3', 'line4', 'line5', ''].join('\n'));
	});

	it('跨 hunk 多块替换保持区间外内容', () => {
		const original = ['a', 'b', 'c', 'd', 'e'].join('\n') + '\n';
		const parsed = parseDiffHunks(['@@ -2,2 +2,3 @@', ' b', '+b2', ' c', '+c2'].join('\n'));
		const out = rebuildModifiedContent(original, parsed);
		expect(out.split('\n')).toEqual(['a', 'b', 'b2', 'c', 'c2', 'd', 'e', '']);
	});
});
