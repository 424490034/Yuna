// info debug 卡解析工具单测：结构化信封直通 + 旧历史结果纯文本兜底锁定

import type { ToolCallSegment } from '../../../../../../../../agent-chat/src/utils/agentChatSegments';
import { buildDebugViewBlockFromToolCall } from '../../../../../../../../agent-chat/src/components/panel/debugCard/utils';

/** 构造 debug 工具调用段 */
function buildSegment(overrides: Partial<ToolCallSegment> = {}): ToolCallSegment {
	return {
		type: 'tool_call',
		name: 'debug',
		args: { action: 'stack_trace' },
		...overrides,
	};
}

describe('buildDebugViewBlockFromToolCall', () => {
	it('旧历史结果（纯文本无 details）走文本兜底', () => {
		const block = buildDebugViewBlockFromToolCall(
			buildSegment({ result: 'plain legacy text' }),
		);
		expect(block).not.toBeNull();
		expect(block?.payload).toBeNull();
		expect(block?.fallbackText).toBe('plain legacy text');
	});

	it('旧历史结果（JSON 无 details 键）仍走文本兜底', () => {
		const legacyJson = JSON.stringify({ stackFrames: [] }, null, 2);
		const block = buildDebugViewBlockFromToolCall(buildSegment({ result: legacyJson }));
		expect(block?.payload).toBeNull();
		expect(block?.fallbackText).toBe(legacyJson);
	});

	it('新信封（text+details）解析出结构化载荷', () => {
		const envelope = JSON.stringify({
			text: 'table text',
			details: {
				action: 'stack_trace',
				success: true,
				stackFrames: [{ id: 7, name: 'main', line: 12 }],
			},
		});
		const block = buildDebugViewBlockFromToolCall(buildSegment({ result: envelope }));
		expect(block?.payload).toMatchObject({
			stackFrames: [{ id: 7, name: 'main', line: 12 }],
		});
		expect(block?.fallbackText).toBe('');
		expect(block?.kind).toBe('inspect');
	});

	it('信封 details 仅透传已知键子集', () => {
		const envelope = JSON.stringify({
			text: 't',
			details: { action: 'sessions', success: true, unknownKey: 'nope', sessions: [{ id: 's1' }] },
		});
		const block = buildDebugViewBlockFromToolCall(
			buildSegment({ args: { action: 'sessions' }, result: envelope }),
		);
		expect(block?.payload).toEqual({ sessions: [{ id: 's1' }] });
	});
});
