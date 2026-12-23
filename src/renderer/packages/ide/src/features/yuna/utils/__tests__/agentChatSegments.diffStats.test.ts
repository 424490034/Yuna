/**
 * countDiffAddDel 增删统计测试：
 * hunk 内以 `---`/`+++` 开头的内容行必须计入增删（此前会被误判成文件头而漏计），
 * 真正的文件头与裸 `--`/`++` 行为保持既有语义。
 */
import { countDiffAddDel } from '../../../../../../agent-chat/src/utils/agentChatSegments';

describe('countDiffAddDel', () => {
	it('标准 diff 统计增删行数', () => {
		const diff = [
			'diff --git a/f.ts b/f.ts',
			'index 1..2 100644',
			'--- a/f.ts',
			'+++ b/f.ts',
			'@@ -1,2 +1,2 @@',
			'-old',
			'+new',
			' context',
		].join('\n');
		expect(countDiffAddDel(diff)).toEqual({ additions: 1, deletions: 1 });
	});

	it('hunk 内 ---/+++ 前缀内容行计入增删', () => {
		const diff = [
			'--- a/q.sql',
			'+++ b/q.sql',
			'@@ -1,3 +1,3 @@',
			' context',
			'--- old comment',
			'+++ new heading',
			'-tail',
		].join('\n');
		expect(countDiffAddDel(diff)).toEqual({ additions: 1, deletions: 2 });
	});

	it('裸 --/++ 行保持既有语义计入增删', () => {
		expect(countDiffAddDel('@@ -1,2 +1,2 @@\n--\n++')).toEqual({ additions: 1, deletions: 1 });
	});

	it('文件头与二进制标记不计入增删', () => {
		const diff = [
			'diff --git a/img.png b/img.png',
			'index 1..2 100644',
			'Binary files a/img.png and b/img.png differ',
		].join('\n');
		expect(countDiffAddDel(diff)).toEqual({ additions: 0, deletions: 0 });
	});
});
