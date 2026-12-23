/**
 * unified diff 反解测试：ai-changes 面板把 git diff 拆成 original/modified 对供 Monaco DiffEditor 渲染。
 */
import { splitUnifiedDiffToSides } from '../../../../../../agent-chat/src/utils/agentDiffSides';

describe('splitUnifiedDiffToSides', () => {
	it('标准 git diff：上下文/删除/新增行正确归侧', () => {
		const diff = [
			'diff --git a/src/a.ts b/src/a.ts',
			'index 111..222 100644',
			'--- a/src/a.ts',
			'+++ b/src/a.ts',
			'@@ -1,3 +1,3 @@',
			' const a = 1;',
			'-const b = 2;',
			'+const b = 20;',
			' const c = 3;',
		].join('\n');
		const sides = splitUnifiedDiffToSides(diff);
		expect(sides.original).toBe('const a = 1;\nconst b = 2;\nconst c = 3;');
		expect(sides.modified).toBe('const a = 1;\nconst b = 20;\nconst c = 3;');
	});

	it('新增文件（--- /+++ 为 /dev/null）：original 为空', () => {
		const diff = [
			'diff --git a/new.ts b/new.ts',
			'new file mode 100644',
			'--- /dev/null',
			'+++ b/new.ts',
			'@@ -0,0 +1,2 @@',
			'+hello',
			'+world',
		].join('\n');
		const sides = splitUnifiedDiffToSides(diff);
		expect(sides.original).toBe('');
		expect(sides.modified).toBe('hello\nworld');
	});

	it('多个 hunk 顺序拼接', () => {
		const diff = [
			'--- a/f.ts',
			'+++ b/f.ts',
			'@@ -1,1 +1,1 @@',
			'-old1',
			'+new1',
			'@@ -10,1 +10,1 @@',
			'-old2',
			'+new2',
		].join('\n');
		const sides = splitUnifiedDiffToSides(diff);
		expect(sides.original).toBe('old1\nold2');
		expect(sides.modified).toBe('new1\nnew2');
	});

	it('hunk 内以 ---/+++ 开头的内容行不被当作文件头丢弃', () => {
		const diff = [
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
		].join('\n');
		const sides = splitUnifiedDiffToSides(diff);
		expect(sides.original).toBe('context\n-- old comment\nselect 1;');
		expect(sides.modified).toBe('context\n++ new heading\nselect 2;');
	});

	it('hunk 内裸 --/++ 行归位进对应侧', () => {
		const diff = ['@@ -1,2 +1,2 @@', '--', '++'].join('\n');
		const sides = splitUnifiedDiffToSides(diff);
		expect(sides.original).toBe('-');
		expect(sides.modified).toBe('+');
	});

	it('无 hunk 头（非 unified 格式）返回空对', () => {
		expect(splitUnifiedDiffToSides('just some text')).toEqual({ original: '', modified: '' });
	});

	it('空 diff 返回空对', () => {
		expect(splitUnifiedDiffToSides('')).toEqual({ original: '', modified: '' });
	});
});
