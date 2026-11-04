/**
 * 检查点锚点反查：从结构化消息中定位最近一次成功的 checkpoint 工具调用。
 */

import { findCheckpointAnchorMessageId, type CheckpointAnchorMessage } from '../checkpointAnchorCore';

/** 构造结构化 assistant 消息内容 */
function assistantWithTool(
	parts: Array<{ name: string; success?: boolean }>,
): string {
	return JSON.stringify({
		_asyncAssistant: 1,
		v: 1,
		parts: parts.map((part, index) => ({
			type: 'tool',
			toolUseId: `call-${index}`,
			name: part.name,
			args: {},
			result: 'ok',
			success: part.success !== false,
		})),
	});
}

/** 构造消息视图 */
function message(id: string, role: string, content: string): CheckpointAnchorMessage {
	return { id, role, content };
}

describe('findCheckpointAnchorMessageId', () => {
	it('返回最近一次成功的 checkpoint 消息 id', () => {
		const messages = [
			message('m1', 'assistant', assistantWithTool([{ name: 'checkpoint' }])),
			message('m2', 'assistant', assistantWithTool([{ name: 'read' }])),
			message('m3', 'assistant', assistantWithTool([{ name: 'checkpoint' }])),
			message('m4', 'assistant', assistantWithTool([{ name: 'grep' }])),
		];
		expect(findCheckpointAnchorMessageId(messages)).toBe('m3');
	});

	it('跳过失败的 checkpoint 工具块', () => {
		const messages = [
			message('m1', 'assistant', assistantWithTool([{ name: 'checkpoint' }])),
			message('m2', 'assistant', assistantWithTool([{ name: 'checkpoint', success: false }])),
		];
		expect(findCheckpointAnchorMessageId(messages)).toBe('m1');
	});

	it('忽略非 assistant 消息与非法内容', () => {
		const messages = [
			message('m1', 'assistant', assistantWithTool([{ name: 'checkpoint' }])),
			message('m2', 'user', assistantWithTool([{ name: 'checkpoint' }])),
			message('m3', 'assistant', 'plain text'),
		];
		expect(findCheckpointAnchorMessageId(messages)).toBe('m1');
	});

	it('兼容历史 XML 协议并跳过失败结果', () => {
		const okXml =
			'\n<tool_call tool="checkpoint">{"goal":"x"}</tool_call>\n' +
			'<tool_result tool="checkpoint" success="true">ok</tool_result>\n';
		const failedXml =
			'\n<tool_call tool="checkpoint">{"goal":"y"}</tool_call>\n' +
			'<tool_result tool="checkpoint" success="false">err</tool_result>\n';
		expect(findCheckpointAnchorMessageId([message('x1', 'assistant', okXml)])).toBe('x1');
		expect(findCheckpointAnchorMessageId([message('x2', 'assistant', failedXml)])).toBeNull();
	});

	it('无检查点时返回 null', () => {
		const messages = [message('m1', 'assistant', assistantWithTool([{ name: 'read' }]))];
		expect(findCheckpointAnchorMessageId(messages)).toBeNull();
	});
});
