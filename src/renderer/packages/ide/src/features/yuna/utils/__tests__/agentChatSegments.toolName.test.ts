/**
 * agentChatSegments 工具名规范化行为测试。
 *
 * 背景：生产会话中模型下发小写/带命名空间工具名（grep / web__fetch / run_command 等），
 * 此前全部落入 summarizeToolActivity 的 default 分支，过程区活动行只显示裸工具名。
 * 断言口径：与既有大写工具名同路径同文案（消费者视角的可读活动行）。
 */
import {
	segmentAssistantContentUnified,
	segmentsFromClosedToolRound,
	segmentsFromPendingToolCall,
} from '../../../../../../agent-chat/src/utils/agentChatSegments';

/** 构造与主进程写入一致的已闭合 tool_call + tool_result 协议片段 */
function closedRound(name: string, args: Record<string, unknown>, result: string): string {
	return [
		`\n<tool_call tool="${name}">${JSON.stringify(args)}</tool_call>`,
		`<tool_result tool="${name}" success="true">${result}</tool_result>\n`,
	].join('');
}

describe('agentChatSegments 工具名规范化', () => {
	const t = (key: string, vars?: Record<string, unknown>) => {
		// 最小 TFunction 替身：只展开本测试涉及的键，键缺失时原样返回（与实现回退一致）
		const dict: Record<string, string> = {
			'agent.activity.searched': '已搜索「{{pattern}}」',
			'agent.activity.searching': '正在搜索「{{pattern}}」',
			'agent.activity.fetched': '已请求 {{method}} {{url}}',
			'agent.activity.fetching': '正在请求 {{method}} {{url}}',
			'agent.activity.ran': '已运行 `{{cmd}}`',
			'agent.activity.running': '正在运行 `{{cmd}}`',
			'agent.summary.searchMatches': '{{count}} 个匹配',
			'agent.summary.cmdOutput': '{{lines}} 行输出',
		};
		let out = dict[key] ?? key;
		if (vars) {
			for (const [k, v] of Object.entries(vars)) {
				out = out.replaceAll(`{{${k}}}`, String(v));
			}
		}
		return out;
	};

	it('小写 grep 完成后渲染「已搜索」而非裸工具名（与 Grep 同路径）', () => {
		const segs = segmentsFromClosedToolRound(
			'grep',
			JSON.stringify({ pattern: 'sessions', path: 'src/main' }),
			'a.ts:1:hit\nb.ts:2:hit',
			true,
			t
		);
		const activity = segs.find((s) => s.type === 'activity');
		expect(activity).toBeDefined();
		expect(activity && 'text' in activity ? activity.text : '').toContain('已搜索');
		expect(activity && 'text' in activity ? activity.text : '').not.toBe('grep');
	});

	it('grep 运行中渲染「正在搜索」pending 行', () => {
		const segs = segmentsFromPendingToolCall('grep', JSON.stringify({ pattern: 'x' }), t);
		const activity = segs.find((s) => s.type === 'activity');
		expect(activity).toBeDefined();
		expect(activity && 'text' in activity ? activity.text : '').toContain('正在搜索');
	});

	it('web__fetch 完成后渲染「已请求」而非裸工具名（与 Fetch 同路径）', () => {
		const segs = segmentsFromClosedToolRound(
			'web__fetch',
			JSON.stringify({ urls: ['https://example.com'] }),
			'<html>ok</html>',
			true,
			t
		);
		const activity = segs.find((s) => s.type === 'activity');
		expect(activity && 'text' in activity ? activity.text : '').toContain('已请求');
	});

	it('run_command 完成后渲染「已运行」并带命令摘要（与 Bash 同路径）', () => {
		const segs = segmentsFromClosedToolRound(
			'run_command',
			JSON.stringify({ command: 'git status --short' }),
			'M file.ts',
			true,
			t
		);
		const activity = segs.find((s) => s.type === 'activity');
		const text = activity && 'text' in activity ? activity.text : '';
		expect(text).toContain('已运行');
		expect(text).toContain('git status');
	});

	it('terminal write 完成后渲染「已运行」并带 data 中的命令正文', () => {
		const segs = segmentsFromClosedToolRound(
			'terminal',
			JSON.stringify({ action: 'write', session_id: 'abcdef123456', data: 'echo hi\r' }),
			'hi',
			true,
			t
		);
		const activity = segs.find((s) => s.type === 'activity');
		const text = activity && 'text' in activity ? activity.text : '';
		expect(text).toContain('已运行');
		expect(text).toContain('echo hi');
	});

	it('整段生产形态 content：小写工具不再产出裸名活动行', () => {
		const content = [
			closedRound('read_file', { relPath: 'a.ts' }, '   1|x'),
			closedRound('grep', { pattern: 'p' }, 'a.ts:1:x'),
			closedRound('web__search', { query: 'q' }, 'results'),
			closedRound('run_command', { command: 'echo hi' }, 'hi'),
		].join('');
		const segs = segmentAssistantContentUnified(content, { t });
		const activities = segs.filter(
			(s): s is Extract<typeof s, { type: 'activity' }> => s.type === 'activity'
		);
		expect(activities.length).toBeGreaterThan(0);
		for (const a of activities) {
			expect(['grep', 'web__search', 'run_command', 'read_file']).not.toContain(a.text.trim());
		}
	});

	it('历史 computer 工具调用仍可渲染（旧会话兼容不空白）', () => {
		const segs = segmentsFromClosedToolRound('computer', JSON.stringify({ action: 'run' }), 'ok', true, t);
		const activity = segs.find((s) => s.type === 'activity');
		expect(activity).toBeDefined();
		expect(activity && 'text' in activity ? activity.text : '').toBe('computer');
	});

	it('未知工具名仍走 default 兜底显示原始名（不误伤新工具）', () => {
		const segs = segmentsFromClosedToolRound('future_tool', '{}', 'ok', true, t);
		const activity = segs.find((s) => s.type === 'activity');
		expect(activity && 'text' in activity ? activity.text : '').toBe('future_tool');
	});
});
