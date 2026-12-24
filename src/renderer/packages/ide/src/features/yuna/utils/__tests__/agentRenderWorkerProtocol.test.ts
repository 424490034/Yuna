/**
 * 渲染 worker 协议测试：消息可序列化校验、行数上限判定与按行截断。
 */
import {
	AGENT_RENDER_MAX_HIGHLIGHT_LINE_CHARS,
	AGENT_RENDER_MAX_HIGHLIGHT_LINES,
	exceedsRenderLineLimits,
	isAgentRenderWorkerRequest,
	isAgentRenderWorkerResponse,
	truncateDiffAtLine,
} from '../../../../../../agent-chat/src/utils/agentRenderWorkerProtocol';

describe('isAgentRenderWorkerRequest', () => {
	it('接受合法 diff 与高亮请求', () => {
		expect(isAgentRenderWorkerRequest({ id: 1, task: { kind: 'diff', diff: 'a' } })).toBe(true);
		expect(
			isAgentRenderWorkerRequest({
				id: 2,
				task: { kind: 'highlight', text: 'const a = 1', lang: 'typescript', colorScheme: 'dark' },
			})
		).toBe(true);
	});

	it('拒绝缺少字段、非数字 id 与非法主题', () => {
		expect(isAgentRenderWorkerRequest(null)).toBe(false);
		expect(isAgentRenderWorkerRequest({})).toBe(false);
		expect(isAgentRenderWorkerRequest({ id: '1', task: { kind: 'diff', diff: 'a' } })).toBe(false);
		expect(isAgentRenderWorkerRequest({ id: 1, task: { kind: 'diff' } })).toBe(false);
		expect(
			isAgentRenderWorkerRequest({
				id: 1,
				task: { kind: 'highlight', text: 'a', lang: 'ts', colorScheme: 'sepia' },
			})
		).toBe(false);
	});
});

describe('isAgentRenderWorkerResponse', () => {
	it('接受合法成功响应', () => {
		expect(
			isAgentRenderWorkerResponse({
				id: 1,
				ok: true,
				result: { kind: 'diff', lines: ['a', '+b'], kinds: ['context', 'add'], truncated: false },
			})
		).toBe(true);
		expect(
			isAgentRenderWorkerResponse({
				id: 2,
				ok: true,
				result: { kind: 'highlight', html: '<span>a</span>', lang: 'ts', degraded: false },
			})
		).toBe(true);
	});

	it('拒绝行数与分类不一致或未知分类', () => {
		expect(
			isAgentRenderWorkerResponse({
				id: 1,
				ok: true,
				result: { kind: 'diff', lines: ['a'], kinds: ['context', 'add'], truncated: false },
			})
		).toBe(false);
		expect(
			isAgentRenderWorkerResponse({
				id: 1,
				ok: true,
				result: { kind: 'diff', lines: ['a'], kinds: ['unknown'], truncated: false },
			})
		).toBe(false);
	});

	it('接受失败响应并拒绝非法 ok 值', () => {
		expect(isAgentRenderWorkerResponse({ id: 1, ok: false, error: 'boom' })).toBe(true);
		expect(isAgentRenderWorkerResponse({ id: 1, ok: 'yes', error: 'boom' })).toBe(false);
	});
});

describe('exceedsRenderLineLimits', () => {
	it('普通文本不超限', () => {
		expect(exceedsRenderLineLimits('const a = 1;\nconst b = 2;')).toBe(false);
	});

	it('超长单行判定超限', () => {
		expect(exceedsRenderLineLimits('a'.repeat(AGENT_RENDER_MAX_HIGHLIGHT_LINE_CHARS + 1))).toBe(true);
	});

	it('行数超过上限判定超限', () => {
		const text = Array.from({ length: AGENT_RENDER_MAX_HIGHLIGHT_LINES + 1 }, () => 'a').join('\n');
		expect(exceedsRenderLineLimits(text)).toBe(true);
	});
});

describe('truncateDiffAtLine', () => {
	it('未超限时原样返回', () => {
		expect(truncateDiffAtLine('a\nb', 100)).toBe('a\nb');
	});

	it('超限时按行截断并追加提示行', () => {
		const text = 'aaaa\nbbbb\ncccc';
		const truncated = truncateDiffAtLine(text, 7);
		expect(truncated.startsWith('aaaa\n')).toBe(true);
		expect(truncated).toContain('已截断');
		expect(truncated).not.toContain('cccc');
	});
});
