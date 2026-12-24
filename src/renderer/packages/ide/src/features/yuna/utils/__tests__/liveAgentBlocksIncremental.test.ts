/**
 * 增量信号测试：applyLiveAgentChatPayload 记录本帧变化块下标集。
 */
import {
	applyLiveAgentChatPayload,
	createEmptyLiveAgentBlocks,
	type LiveAgentBlocksState,
} from '../liveAgentBlocks';

describe('applyLiveAgentChatPayload changed 下标集', () => {
	it('delta 追加 → changed 仅含尾块下标', () => {
		let st: LiveAgentBlocksState = createEmptyLiveAgentBlocks();
		st = applyLiveAgentChatPayload(st, { type: 'delta', text: 'A' });
		expect(st.changed).toBeDefined();
		expect(st.changed!.size).toBe(1);
		// 首个 delta 新建 text 块（下标 0）
		expect(st.changed!.has(0)).toBe(true);
		st = applyLiveAgentChatPayload(st, { type: 'delta', text: 'B' });
		// 追加进同一块（仍下标 0）
		expect(st.changed!.has(0)).toBe(true);
		expect(st.changed!.size).toBe(1);
	});

	it('tool_result → changed 仅含被收尾的工具块下标', () => {
		let st = createEmptyLiveAgentBlocks();
		st = applyLiveAgentChatPayload(st, { type: 'tool_call', name: 'run_command', args: '{}', toolCallId: 't1' });
		const callIdx = st.blocks.length - 1;
		st = applyLiveAgentChatPayload(st, {
			type: 'tool_result', name: 'run_command', result: 'ok', success: true, toolCallId: 't1',
		});
		expect(st.changed!.has(callIdx)).toBe(true);
		expect(st.changed!.size).toBe(1);
	});

	it('非变更 payload（parentToolCallId 子流）→ changed 为空集合', () => {
		const st = applyLiveAgentChatPayload(createEmptyLiveAgentBlocks(), {
			type: 'delta', text: 'x', parentToolCallId: 'sub-1',
		});
		expect(st.changed).toBeDefined();
		expect(st.changed!.size).toBe(0);
	});

	it('thinking 封口连带：tool_call 关闭尾思考时两个下标都记录', () => {
		let st = createEmptyLiveAgentBlocks();
		st = applyLiveAgentChatPayload(st, { type: 'thinking_delta', text: '思考内容' });
		const thinkIdx = st.blocks.length - 1;
		st = applyLiveAgentChatPayload(st, { type: 'tool_call', name: 'run_command', args: '{}', toolCallId: 't1' });
		// closeTrailingRootThinking 改写尾思考 + applyToolCallRoot 新建工具块
		expect(st.changed!.has(thinkIdx)).toBe(true);
		expect(st.changed!.has(thinkIdx + 1)).toBe(true);
	});
});
