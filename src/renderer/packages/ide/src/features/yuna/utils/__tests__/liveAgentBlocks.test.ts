/**
 * liveAgentBlocks 流式块状态机测试
 *
 * 覆盖：TodoWrite 流式参数不提前出 plan_todo 卡片、tool_call 与 tool_result
 * 按 toolCallId 配对去重、根/nested thinking 与正文块的组织、thinking 计时切分。
 */
import {
	applyLiveAgentChatPayload,
	createEmptyLiveAgentBlocks,
	extractTodosFromLiveBlocks,
	liveBlocksToAssistantSegments,
} from '../../../../../../agent-chat/src/utils/liveAgentBlocks';
import type { AssistantSegment } from '../../../../../../agent-chat/src/utils/agentChatSegments';
import { defaultT } from '../../../../../../agent-chat/src/i18n';

describe('liveAgentBlocks', () => {
	afterEach(() => {
		jest.useRealTimers();
	});

	it('extractTodosFromLiveBlocks 忽略 TodoWrite streaming_args partialJson', () => {
		let st = createEmptyLiveAgentBlocks();
		st = applyLiveAgentChatPayload(st, {
			type: 'tool_input_delta',
			name: 'TodoWrite',
			partialJson: '{"todos":[{"content":"A","status":"completed"},{"content":"B","status":"completed"}]}',
			index: 0,
		});
		expect(extractTodosFromLiveBlocks(st.blocks)).toBeNull();
	});

	it('extractTodosFromLiveBlocks 使用 tool_call 之后的 args', () => {
		let st = createEmptyLiveAgentBlocks();
		st = applyLiveAgentChatPayload(st, {
			type: 'tool_input_delta',
			name: 'TodoWrite',
			partialJson: '{"todos":[{"content":"A","status":"completed"}]}',
			index: 0,
		});
		st = applyLiveAgentChatPayload(st, {
			type: 'tool_call',
			name: 'TodoWrite',
			args: '{"todos":[{"content":"A","status":"pending"},{"content":"B","status":"in_progress"}]}',
			toolCallId: 'call-tw-1',
		});
		const todos = extractTodosFromLiveBlocks(st.blocks);
		expect(todos).not.toBeNull();
		expect(todos!.map((x) => x.status)).toEqual(['pending', 'in_progress']);
	});

	it('liveBlocksToAssistantSegments 对 TodoWrite streaming_args 显示 pending 活动行而非 plan_todo', () => {
		let st = createEmptyLiveAgentBlocks();
		st = applyLiveAgentChatPayload(st, {
			type: 'tool_input_delta',
			name: 'TodoWrite',
			partialJson: '{"todos":[{"content":"X","status":"completed"}]}',
			index: 0,
		});
		const segs = liveBlocksToAssistantSegments(st.blocks, defaultT);
		expect(segs.some((s) => s.type === 'plan_todo')).toBe(false);
		const act = segs.filter((s) => s.type === 'activity');
		expect(act.length).toBeGreaterThanOrEqual(1);
		expect(act[0] && act[0].type === 'activity' && act[0].status).toBe('pending');
	});

	it('合并 delta 与 tool_input_delta 到块中', () => {
		let st = createEmptyLiveAgentBlocks();
		st = applyLiveAgentChatPayload(st, { type: 'delta', text: 'Hi ' });
		st = applyLiveAgentChatPayload(st, { type: 'delta', text: 'there' });
		st = applyLiveAgentChatPayload(st, {
			type: 'tool_input_delta',
			name: 'Read',
			partialJson: '{"file_path":"a.ts"',
			index: 0,
		});
		expect(st.blocks.filter((b) => b.type === 'text')).toHaveLength(1);
		const txt = st.blocks.find((b) => b.type === 'text');
		expect(txt && txt.type === 'text' && txt.text).toBe('Hi there');
		const tool = st.blocks.find((b) => b.type === 'tool');
		expect(tool && tool.type === 'tool' && tool.phase).toBe('streaming_args');
	});

	it('liveBlocksToAssistantSegments 合并工具预览且不重复活动行', () => {
		let st = createEmptyLiveAgentBlocks();
		st = applyLiveAgentChatPayload(st, {
			type: 'tool_input_delta',
			name: 'Write',
			partialJson: '{"file_path":"x.txt","content":"ab',
			index: 0,
		});
		const segs = liveBlocksToAssistantSegments(st.blocks, defaultT);
		const activities = segs.filter((s) => s.type === 'activity');
		const edits = segs.filter((s) => s.type === 'file_edit');
		expect(activities.length).toBeGreaterThanOrEqual(1);
		expect(edits.length).toBeGreaterThanOrEqual(1);
	});

	it('按 toolCallId 配对 tool_call 与 tool_result', () => {
		let st = createEmptyLiveAgentBlocks();
		st = applyLiveAgentChatPayload(st, {
			type: 'tool_input_delta',
			name: 'Read',
			partialJson: '{}',
			index: 0,
		});
		st = applyLiveAgentChatPayload(st, {
			type: 'tool_call',
			name: 'Read',
			args: '{"file_path":"p"}',
			toolCallId: 'call-1',
		});
		st = applyLiveAgentChatPayload(st, {
			type: 'tool_result',
			name: 'Read',
			result: 'ok',
			success: true,
			toolCallId: 'call-1',
		});
		const tools = st.blocks.filter((b) => b.type === 'tool');
		const done = tools.filter((b) => b.type === 'tool' && b.phase === 'done');
		expect(done).toHaveLength(1);
	});

	it('tool_result 后重复 tool_call 去重并保留 done 顺序', () => {
		let st = createEmptyLiveAgentBlocks();
		st = applyLiveAgentChatPayload(st, {
			type: 'tool_call',
			name: 'Bash',
			args: '{"command":"npm test"}',
			toolCallId: 'call-cmd-1',
		});
		st = applyLiveAgentChatPayload(st, {
			type: 'tool_result',
			name: 'Bash',
			result: 'ok',
			success: true,
			toolCallId: 'call-cmd-1',
		});
		st = applyLiveAgentChatPayload(st, {
			type: 'tool_call',
			name: 'Bash',
			args: '{"command":"npm test"}',
			toolCallId: 'call-cmd-1',
		});
		const tools = st.blocks.filter((b) => b.type === 'tool');
		expect(tools).toHaveLength(1);
		expect(tools[0] && tools[0].type === 'tool' && tools[0].phase).toBe('done');
	});

	it('迟到 tool_call 依据 toolCallId 回填孤儿 result', () => {
		let st = createEmptyLiveAgentBlocks();
		st = applyLiveAgentChatPayload(st, {
			type: 'tool_result',
			name: 'Bash',
			result: 'ok',
			success: true,
			toolCallId: 'call-cmd-2',
		});
		st = applyLiveAgentChatPayload(st, {
			type: 'tool_call',
			name: 'Bash',
			args: '{"command":"npm test"}',
			toolCallId: 'call-cmd-2',
		});
		const tools = st.blocks.filter((b) => b.type === 'tool');
		expect(tools).toHaveLength(1);
		expect(tools[0] && tools[0].type === 'tool' && tools[0].phase).toBe('done');
		expect(tools[0] && tools[0].type === 'tool' && tools[0].argsJson).toBe('{"command":"npm test"}');
	});

	it('重复 tool_result 按 toolCallId 去重', () => {
		let st = createEmptyLiveAgentBlocks();
		st = applyLiveAgentChatPayload(st, {
			type: 'tool_call',
			name: 'Read',
			args: '{"file_path":"p"}',
			toolCallId: 'call-read-1',
		});
		st = applyLiveAgentChatPayload(st, {
			type: 'tool_result',
			name: 'Read',
			result: 'ok',
			success: true,
			toolCallId: 'call-read-1',
		});
		st = applyLiveAgentChatPayload(st, {
			type: 'tool_result',
			name: 'Read',
			result: 'ok',
			success: true,
			toolCallId: 'call-read-1',
		});
		const tools = st.blocks.filter((b) => b.type === 'tool');
		expect(tools).toHaveLength(1);
		expect(tools[0] && tools[0].type === 'tool' && tools[0].phase).toBe('done');
	});

	it('根 thinking 保持内联顺序', () => {
		let st = createEmptyLiveAgentBlocks();
		st = applyLiveAgentChatPayload(st, { type: 'thinking_delta', text: 'Planning edits' });
		st = applyLiveAgentChatPayload(st, {
			type: 'tool_input_delta',
			name: 'grep',
			partialJson: '{"pattern":"x"}',
			index: 0,
		});
		st = applyLiveAgentChatPayload(st, { type: 'delta', text: 'Done.' });
		const segs = liveBlocksToAssistantSegments(st.blocks, defaultT);
		expect(segs[0]?.type).toBe('thinking');
		expect(segs[1]?.type).toBe('activity');
		expect(segs[2]?.type).toBe('markdown');
	});

	it('命令类工具执行中渲染 tool_call 工具卡（不再被待定活动抑制）', () => {
		let st = createEmptyLiveAgentBlocks();
		st = applyLiveAgentChatPayload(st, {
			type: 'tool_call',
			name: 'run_command',
			args: '{"command":"pnpm test"}',
			toolCallId: 'call-run-1',
		});
		const segs = liveBlocksToAssistantSegments(st.blocks, defaultT);
		const tools = segs.filter((s) => s.type === 'tool_call');
		expect(tools).toHaveLength(1);
		expect(tools[0]).toMatchObject({
			type: 'tool_call',
			name: 'run_command',
			args: { command: 'pnpm test' },
			result: undefined,
		});
		expect(segs.some((s) => s.type === 'activity')).toBe(false);
	});

	it('命令类工具完成后 tool_call 携带结果与成功态', () => {
		let st = createEmptyLiveAgentBlocks();
		st = applyLiveAgentChatPayload(st, {
			type: 'tool_call',
			name: 'run_command',
			args: '{"command":"pnpm test"}',
			toolCallId: 'call-run-2',
		});
		st = applyLiveAgentChatPayload(st, {
			type: 'tool_result',
			name: 'run_command',
			result: 'all passed',
			success: true,
			toolCallId: 'call-run-2',
		});
		const tools = liveBlocksToAssistantSegments(st.blocks, defaultT).filter((s) => s.type === 'tool_call');
		expect(tools).toHaveLength(1);
		expect(tools[0]).toMatchObject({
			type: 'tool_call',
			name: 'run_command',
			result: 'all passed',
			success: true,
		});
	});

	it('tool_progress 不再产出重复活动行', () => {
		let st = createEmptyLiveAgentBlocks();
		st = applyLiveAgentChatPayload(st, { type: 'tool_progress', name: 'run_command', phase: 'executing' });
		const segs = liveBlocksToAssistantSegments(st.blocks, defaultT);
		expect(segs).toHaveLength(0);
	});

	it('begin_outcome 落定后产出不可见 outcome_marker 而非工具卡', () => {
		let st = createEmptyLiveAgentBlocks();
		st = applyLiveAgentChatPayload(st, {
			type: 'tool_call',
			name: 'begin_outcome',
			args: '{}',
			toolCallId: 'call-out-1',
		});
		let segs = liveBlocksToAssistantSegments(st.blocks, defaultT);
		expect(segs.filter((s) => s.type === 'outcome_marker')).toHaveLength(1);
		expect(segs.some((s) => s.type === 'tool_call')).toBe(false);

		st = applyLiveAgentChatPayload(st, {
			type: 'tool_result',
			name: 'begin_outcome',
			result: 'ok',
			success: true,
			toolCallId: 'call-out-1',
		});
		segs = liveBlocksToAssistantSegments(st.blocks, defaultT);
		expect(segs.filter((s) => s.type === 'outcome_marker')).toHaveLength(1);
		expect(segs.some((s) => s.type === 'tool_call')).toBe(false);
	});

	it('begin_outcome 参数流阶段不产出分段标记', () => {
		let st = createEmptyLiveAgentBlocks();
		st = applyLiveAgentChatPayload(st, {
			type: 'tool_input_delta',
			name: 'begin_outcome',
			partialJson: '{}',
			index: 0,
		});
		const segs = liveBlocksToAssistantSegments(st.blocks, defaultT);
		expect(segs).toHaveLength(0);
	});

	it('nested 子 agent 的 thinking 与输出不进入主聊天块', () => {
		let st = createEmptyLiveAgentBlocks();
		st = applyLiveAgentChatPayload(st, { type: 'delta', text: 'Root start. ' });
		st = applyLiveAgentChatPayload(st, {
			type: 'thinking_delta',
			text: 'Nested thoughts',
			parentToolCallId: 'task-create-1',
			nestingDepth: 1,
		});
		st = applyLiveAgentChatPayload(st, {
			type: 'delta',
			text: 'Nested output',
			parentToolCallId: 'task-create-1',
			nestingDepth: 1,
		});
		st = applyLiveAgentChatPayload(st, { type: 'delta', text: 'Root done.' });

		const segs = liveBlocksToAssistantSegments(st.blocks, defaultT);

		expect(segs).toHaveLength(1);
		expect(segs[0]).toMatchObject({ type: 'markdown', text: 'Root start. Root done.' });
	});

	it('长根 thinking 稳定切分为多块', () => {
		let st = createEmptyLiveAgentBlocks();
		st = applyLiveAgentChatPayload(st, {
			type: 'thinking_delta',
			text: 'First idea is to inspect the search path.\n\nThen compare the edit flow with the current renderer.',
		});
		const thinkingBlocks = st.blocks.filter((b) => b.type === 'thinking');
		expect(thinkingBlocks.length).toBeGreaterThanOrEqual(2);
		const segs = liveBlocksToAssistantSegments(st.blocks, defaultT);
		const thinkingSegs = segs.filter((s) => s.type === 'thinking');
		expect(thinkingSegs.length).toBeGreaterThanOrEqual(2);
	});

	it('交错 thinking_delta 时根正文合并为单一 markdown', () => {
		let st = createEmptyLiveAgentBlocks();
		st = applyLiveAgentChatPayload(st, { type: 'delta', text: 'H' });
		st = applyLiveAgentChatPayload(st, { type: 'thinking_delta', text: 't' });
		st = applyLiveAgentChatPayload(st, { type: 'delta', text: 'i' });
		const texts = st.blocks.filter((b) => b.type === 'text');
		expect(texts).toHaveLength(1);
		expect(texts[0] && texts[0].type === 'text' && texts[0].text).toBe('Hi');
		const mdSegs = liveBlocksToAssistantSegments(st.blocks, defaultT).filter((s) => s.type === 'markdown');
		expect(mdSegs).toHaveLength(1);
	});

	it('thinking 之后的工具块阻止根正文跨块合并', () => {
		let st = createEmptyLiveAgentBlocks();
		st = applyLiveAgentChatPayload(st, { type: 'delta', text: 'A' });
		st = applyLiveAgentChatPayload(st, { type: 'thinking_delta', text: '…' });
		st = applyLiveAgentChatPayload(st, {
			type: 'tool_input_delta',
			name: 'Read',
			partialJson: '{}',
			index: 0,
		});
		st = applyLiveAgentChatPayload(st, { type: 'delta', text: 'B' });
		const texts = st.blocks.filter((b) => b.type === 'text');
		expect(texts).toHaveLength(2);
		expect(texts[0] && texts[0].type === 'text' && texts[0].text).toBe('A');
		expect(texts[1] && texts[1].type === 'text' && texts[1].text).toBe('B');
	});

	it('后续输出开始后每个根 thinking 块独立计时关闭', () => {
		jest.useFakeTimers();

		let st = createEmptyLiveAgentBlocks();
		jest.setSystemTime(new Date('2026-04-05T12:00:00.000Z'));
		st = applyLiveAgentChatPayload(st, { type: 'thinking_delta', text: 'Inspect state' });

		jest.setSystemTime(new Date('2026-04-05T12:00:02.000Z'));
		st = applyLiveAgentChatPayload(st, { type: 'tool_progress', name: 'Grep', phase: 'executing' });

		jest.setSystemTime(new Date('2026-04-05T12:00:05.000Z'));
		st = applyLiveAgentChatPayload(st, { type: 'thinking_delta', text: 'Prepare patch' });

		jest.setSystemTime(new Date('2026-04-05T12:00:09.000Z'));
		st = applyLiveAgentChatPayload(st, { type: 'delta', text: 'Done.' });

		const segs = liveBlocksToAssistantSegments(st.blocks, defaultT);
		const thinkingSegs = segs.filter((s) => s.type === 'thinking');
		expect(thinkingSegs).toHaveLength(2);
		expect(thinkingSegs[0] && thinkingSegs[0].type === 'thinking' && thinkingSegs[0].startedAt).toBe(
			Date.parse('2026-04-05T12:00:00.000Z')
		);
		expect(thinkingSegs[0] && thinkingSegs[0].type === 'thinking' && thinkingSegs[0].endedAt).toBe(
			Date.parse('2026-04-05T12:00:02.000Z')
		);
		expect(thinkingSegs[1] && thinkingSegs[1].type === 'thinking' && thinkingSegs[1].startedAt).toBe(
			Date.parse('2026-04-05T12:00:05.000Z')
		);
		expect(thinkingSegs[1] && thinkingSegs[1].type === 'thinking' && thinkingSegs[1].endedAt).toBe(
			Date.parse('2026-04-05T12:00:09.000Z')
		);
	});

	it('tool_render_details 事件按 toolCallId 关联并渲染细节（晚于 tool_result 也生效）', () => {
		let st = createEmptyLiveAgentBlocks();
		st = applyLiveAgentChatPayload(st, {
			type: 'tool_call',
			name: 'edit',
			args: '{"path":"src/a.ts"}',
			toolCallId: 'call-rd-1',
		});
		st = applyLiveAgentChatPayload(st, {
			type: 'tool_result',
			name: 'edit',
			result: 'Updated src/a.ts',
			success: true,
			toolCallId: 'call-rd-1',
		});
		st = applyLiveAgentChatPayload(st, {
			type: 'tool_render_details',
			toolCallId: 'call-rd-1',
			name: 'edit',
			details: { checkoutNotice: 'Edited worktree: feature (session: main)' },
		});
		const segs = liveBlocksToAssistantSegments(st.blocks, defaultT);
		const texts = segs
			.filter((s): s is Extract<AssistantSegment, { type: 'activity' }> => s.type === 'activity')
			.map((s) => s.text);
		expect(texts.some((text) => text.includes('Edited worktree: feature'))).toBe(true);
		expect(JSON.stringify(segs)).not.toContain('yuna-tool-details');
	});
});
