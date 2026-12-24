/**
 * 渲染 worker 纯逻辑测试：diff 解析结果与同步实现一致，超大/超行输入降级不触发语法高亮。
 */
import { classifyUnifiedDiffLines } from '../../../../../../agent-chat/src/utils/unifiedDiffLines';
import { runAgentRenderTask } from '../../../../../../agent-chat/src/utils/agentRenderWorkerCore';
import {
	AGENT_RENDER_MAX_HIGHLIGHT_CHARS,
	AGENT_RENDER_MAX_HIGHLIGHT_LINES,
} from '../../../../../../agent-chat/src/utils/agentRenderWorkerProtocol';

describe('runAgentRenderTask diff', () => {
	it('拆分与分类结果和主线程实现一致', async () => {
		const diff = [
			'diff --git a/a.ts b/a.ts',
			'--- a/a.ts',
			'+++ b/a.ts',
			'@@ -1,2 +1,2 @@',
			'-const a = 1;',
			'+const a = 2;',
			' const b = 3;',
		].join('\n');
		const result = await runAgentRenderTask({ kind: 'diff', diff });
		expect(result.kind).toBe('diff');
		if (result.kind !== 'diff') return;
		const lines = diff.split('\n');
		expect(result.lines).toEqual(lines);
		expect(result.kinds).toEqual(classifyUnifiedDiffLines(lines));
		expect(result.truncated).toBe(false);
	});

	it('空 diff 返回单空行上下文分类', async () => {
		const result = await runAgentRenderTask({ kind: 'diff', diff: '' });
		expect(result).toEqual({ kind: 'diff', lines: [''], kinds: ['context'], truncated: false });
	});
});

describe('runAgentRenderTask highlight 降级', () => {
	it('空文本直接返回空结果', async () => {
		const result = await runAgentRenderTask({
			kind: 'highlight',
			text: '',
			lang: 'typescript',
			colorScheme: 'dark',
		});
		expect(result).toEqual({ kind: 'highlight', html: '', lang: 'typescript', degraded: false });
	});

	it('超过字符上限降级且不加载 shiki', async () => {
		const result = await runAgentRenderTask({
			kind: 'highlight',
			text: 'a'.repeat(AGENT_RENDER_MAX_HIGHLIGHT_CHARS + 1),
			lang: 'typescript',
			colorScheme: 'dark',
		});
		expect(result).toEqual({ kind: 'highlight', html: '', lang: 'typescript', degraded: true });
	});

	it('超过行数上限降级', async () => {
		const text = Array.from({ length: AGENT_RENDER_MAX_HIGHLIGHT_LINES + 1 }, () => 'a').join('\n');
		const result = await runAgentRenderTask({
			kind: 'highlight',
			text,
			lang: 'typescript',
			colorScheme: 'dark',
		});
		expect(result.kind).toBe('highlight');
		if (result.kind !== 'highlight') return;
		expect(result.degraded).toBe(true);
		expect(result.html).toBe('');
	});
});

