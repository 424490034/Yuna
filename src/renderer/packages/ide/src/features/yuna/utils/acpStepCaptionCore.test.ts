/** 工具步摘要输入派生用例：取最近已完成工具步、跳过进行中、无工具返回空。 */

import { buildStepCaptionInput, buildStepCaptionInputs, toolContentText } from '../../../../../agent-chat/src/utils/acpStepCaptionCore';
import type { AcpLiveBlock } from '../../../../../agent-chat/src/utils/acpStreamAdapter';

/** 构造工具块 */
function toolBlock(
	overrides: Partial<Extract<AcpLiveBlock, { type: 'tool' }>> = {},
): Extract<AcpLiveBlock, { type: 'tool' }> {
	return {
		id: 'b-tool',
		type: 'tool',
		toolCallId: 'call-1',
		title: 'Run tests',
		toolKind: 'execute',
		status: 'completed',
		...overrides,
	};
}

describe('buildStepCaptionInput', () => {
	it('取最近已完成工具步并带上工具前发言', () => {
		const blocks: AcpLiveBlock[] = [
			{ id: 't1', type: 'text', text: 'I will run the suite' },
			toolBlock({ terminalText: '2 passing' }),
		];
		const input = buildStepCaptionInput(blocks);
		expect(input?.key).toBe('call-1');
		expect(input?.digest).toContain('I will run the suite');
		expect(input?.digest).toContain('2 passing');
		expect(input?.digest).toContain('状态：completed');
	});

	it('忽略进行中的工具步', () => {
		const blocks: AcpLiveBlock[] = [toolBlock({ status: 'in_progress' })];
		expect(buildStepCaptionInput(blocks)).toBeNull();
	});

	it('无工具步返回 null', () => {
		const blocks: AcpLiveBlock[] = [{ id: 't1', type: 'text', text: 'hi' }];
		expect(buildStepCaptionInput(blocks)).toBeNull();
	});

	it('取最后一个已完成工具步', () => {
		const blocks: AcpLiveBlock[] = [
			toolBlock({ toolCallId: 'a', terminalText: 'first' }),
			toolBlock({ toolCallId: 'b', terminalText: 'second' }),
		];
		expect(buildStepCaptionInput(blocks)?.key).toBe('b');
	});
});

describe('buildStepCaptionInputs', () => {
	it('按出现顺序为每个已完成工具步各生成一条，跳过进行中', () => {
		const blocks: AcpLiveBlock[] = [
			{ id: 't1', type: 'text', text: 'first run' },
			toolBlock({ toolCallId: 'a', terminalText: 'A done' }),
			toolBlock({ toolCallId: 'b', status: 'in_progress' }),
			{ id: 't2', type: 'text', text: 'second run' },
			toolBlock({ toolCallId: 'c', terminalText: 'C done' }),
		];
		const inputs = buildStepCaptionInputs(blocks);
		expect(inputs.map((input) => input.key)).toEqual(['a', 'c']);
		expect(inputs[0]?.digest).toContain('first run');
		expect(inputs[0]?.digest).toContain('A done');
		expect(inputs[1]?.digest).toContain('second run');
		expect(inputs[1]?.digest).toContain('C done');
	});

	it('无已完成工具步返回空数组', () => {
		expect(buildStepCaptionInputs([{ id: 't1', type: 'text', text: 'hi' }])).toEqual([]);
		expect(buildStepCaptionInputs([toolBlock({ status: 'pending' })])).toEqual([]);
	});
});

describe('toolContentText', () => {
	it('优先使用终端输出', () => {
		expect(toolContentText(toolBlock({ terminalText: 'out' }))).toBe('out');
	});

	it('内容片段退化为文本拼接', () => {
		const block = toolBlock({ content: [{ type: 'content', text: 'done' }] });
		expect(toolContentText(block)).toBe('done');
	});

	it('差异片段给出路径与增删行数', () => {
		const block = toolBlock({
			content: [{ type: 'diff', path: 'a.ts', oldText: 'x', newText: 'yy' }],
		});
		expect(toolContentText(block)).toContain('a.ts (+2/-1)');
	});
});
