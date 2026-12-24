/**
 * 渲染 worker 客户端回退测试：测试环境无 Worker 时，
 * diff 解析回退主线程且结果与同步分类一致，超限高亮直接降级。
 */
import { classifyUnifiedDiffLines } from '../../../../../../agent-chat/src/utils/unifiedDiffLines';
import { highlightCodeInWorker, parseUnifiedDiffInWorker } from '../../../../../../agent-chat/src/utils/agentRenderWorkerClient';
import { AGENT_RENDER_MAX_HIGHLIGHT_CHARS } from '../../../../../../agent-chat/src/utils/agentRenderWorkerProtocol';

describe('parseUnifiedDiffInWorker 回退', () => {
	it('无 Worker 时回退主线程且结果与同步实现一致', async () => {
		const diff = [
			'diff --git a/q.sql b/q.sql',
			'--- a/q.sql',
			'+++ b/q.sql',
			'@@ -1,3 +1,3 @@',
			' -- 注释行',
			'-select 1;',
			'+select 2;',
		].join('\n');
		const parsed = await parseUnifiedDiffInWorker(diff);
		const lines = diff.split('\n');
		expect(parsed.lines).toEqual(lines);
		expect(parsed.kinds).toEqual(classifyUnifiedDiffLines(lines));
		expect(parsed.truncated).toBe(false);
	});

	it('重复调用命中缓存仍返回一致结果', async () => {
		const diff = '@@ -1,1 +1,1 @@\n-a\n+b';
		const first = await parseUnifiedDiffInWorker(diff);
		const second = await parseUnifiedDiffInWorker(diff);
		expect(second).toEqual(first);
	});
});

describe('highlightCodeInWorker 回退降级', () => {
	it('空文本返回空结果', async () => {
		const result = await highlightCodeInWorker({ text: '', lang: 'ts', colorScheme: 'dark' });
		expect(result).toEqual({ html: '', lang: 'ts', degraded: false });
	});

	it('超过字符上限在主线程直接降级，不触发语法高亮', async () => {
		const result = await highlightCodeInWorker({
			text: 'a'.repeat(AGENT_RENDER_MAX_HIGHLIGHT_CHARS + 1),
			lang: 'ts',
			colorScheme: 'light',
		});
		expect(result.degraded).toBe(true);
		expect(result.html).toBe('');
	});
});
