/**
 * unified diff 行级分类测试：
 * hunk 内以 `---`/`+++` 开头的内容行（SQL 注释、Markdown 分隔线、顶层 `--`/`++` 文本）
 * 必须按 hunk 头剩余行数配额归位为删除/新增，而不是被误认成文件头。
 */
import { classifyUnifiedDiffLines, parseUnifiedDiffHunkCounts } from '../../../../../../agent-chat/src/utils/unifiedDiffLines';

describe('parseUnifiedDiffHunkCounts', () => {
	it('标准两段 hunk 头解析行列数（省略计数按 1）', () => {
		expect(parseUnifiedDiffHunkCounts('@@ -3,4 +3,5 @@ fn main() {')).toEqual({ old: 4, new: 5 });
		expect(parseUnifiedDiffHunkCounts('@@ -1 +1 @@')).toEqual({ old: 1, new: 1 });
		expect(parseUnifiedDiffHunkCounts('@@ -0,0 +1,2 @@')).toEqual({ old: 0, new: 2 });
	});

	it('combined（@@@）与畸形头返回 null', () => {
		expect(parseUnifiedDiffHunkCounts('@@@ -1,2 -1,2 +1,3 @@@')).toBeNull();
		expect(parseUnifiedDiffHunkCounts('@@ -oops,2 +1,2 @@')).toBeNull();
		expect(parseUnifiedDiffHunkCounts('@@ -,1 +,1 @@')).toBeNull();
	});
});

describe('classifyUnifiedDiffLines', () => {
	it('hunk 头之前的文件头与元信息行归类 meta', () => {
		const lines = [
			'diff --git a/f.ts b/f.ts',
			'index 111..222 100644',
			'--- a/f.ts',
			'+++ b/f.ts',
		];
		expect(classifyUnifiedDiffLines(lines)).toEqual([
			'meta',
			'meta',
			'meta',
			'meta',
		]);
	});

	it('hunk 头归类 hunk 并装载行数配额', () => {
		const kinds = classifyUnifiedDiffLines(['@@ -1,2 +1,2 @@', '-a', '+b']);
		expect(kinds).toEqual(['hunk', 'del', 'add']);
	});

	it('hunk 内以 ---/+++ 开头的内容行归位删除/新增', () => {
		const lines = [
			'diff --git a/q.sql b/q.sql',
			'index 1..2 100644',
			'--- a/q.sql',
			'+++ b/q.sql',
			'@@ -1,3 +1,3 @@',
			' context',
			'--- old comment',
			'+++ new heading',
			'-select 1;',
			'+select 2;',
		];
		expect(classifyUnifiedDiffLines(lines)).toEqual([
			'meta',
			'meta',
			'meta',
			'meta',
			'hunk',
			'context',
			'del',
			'add',
			'del',
			'add',
		]);
	});

	it('hunk 内裸 --/++ 行归位删除/新增', () => {
		const kinds = classifyUnifiedDiffLines(['@@ -1,2 +1,2 @@', '--', '++']);
		expect(kinds).toEqual(['hunk', 'del', 'add']);
	});

	it('行数配额耗尽后 --- 恢复文件头判定（多文件 diff）', () => {
		const lines = [
			'diff --git a/a.md b/a.md',
			'--- a/a.md',
			'+++ b/a.md',
			'@@ -1 +1 @@',
			'-old',
			'+new',
			'diff --git a/b.md b/b.md',
			'--- a/b.md',
			'+++ b/b.md',
		];
		expect(classifyUnifiedDiffLines(lines)).toEqual([
			'meta',
			'meta',
			'meta',
			'hunk',
			'del',
			'add',
			'meta',
			'meta',
			'meta',
		]);
	});

	it('配额超报（hunk 内出现异前缀行）后重新按 hunk 外规则判定', () => {
		const lines = ['@@ -1,1 +1,1 @@', '-x', 'unrelated line', '--- trailing header'];
		expect(classifyUnifiedDiffLines(lines)).toEqual(['hunk', 'del', 'context', 'meta']);
	});

	it('hunk 内 \\ No newline 标记为 skip，hunk 外为 meta', () => {
		const inside = classifyUnifiedDiffLines(['@@ -1 +1 @@', '-a', '\\ No newline at end of file']);
		expect(inside).toEqual(['hunk', 'del', 'skip']);
		const outside = classifyUnifiedDiffLines(['\\ No newline at end of file']);
		expect(outside).toEqual(['meta']);
	});

	it('hunk 内上下文行（含空串行）归类 context', () => {
		const kinds = classifyUnifiedDiffLines(['@@ -1,3 +1,3 @@', ' a', '', ' b']);
		expect(kinds).toEqual(['hunk', 'context', 'context', 'context']);
	});

	it('hunk 外裸 --/++ 行保持宽松判定（删除/新增）', () => {
		expect(classifyUnifiedDiffLines(['--', '++'])).toEqual(['del', 'add']);
	});
});
