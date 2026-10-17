import { buildAssistantModelMessages } from './chatHistoryReplayCore';
import type { ModelMessage } from 'ai';

/** 从消息 content 安全取块数组（字符串形态返回空数组） */
function contentBlocks(message: ModelMessage | undefined): Array<Record<string, unknown>> {
	const content = (message as { content?: unknown } | undefined)?.content;
	return Array.isArray(content) ? (content as Array<Record<string, unknown>>) : [];
}

/** 构造结构化 assistant 消息（_asyncAssistant v1 包络；含 xd:// 设备调用与普通调用） */
function makeStructuredContent(): string {
	return JSON.stringify({
		_asyncAssistant: 1,
		v: 1,
		parts: [
			{ type: 'text', text: '查询记忆', step: 0 },
			{
				type: 'tool',
				toolUseId: 'call-1',
				name: 'xd://memory_search',
				args: { filename: 'a.md' },
				result: 'found',
				success: true,
				step: 0,
			},
			{
				type: 'tool',
				toolUseId: 'call-2',
				name: 'read_file',
				args: { relPath: 'a.ts' },
				result: 'content',
				success: true,
				step: 1,
			},
		],
	});
}

describe('历史重放 xd:// 调用名归一', () => {
	it('tool-call 与 tool-result 的 toolName 剥 xd:// 前缀（provider 拒绝 :// 函数名）', () => {
		const messages = buildAssistantModelMessages(makeStructuredContent());
		// info 全部消息（assistant tool-call + tool 消息 tool-result）无 xd:// 残留
		const allNames = messages.flatMap((message) =>
			contentBlocks(message).map((block) => String(block.toolName ?? '')),
		);
		expect(allNames).toContain('memory_search');
		expect(allNames).toContain('read_file');
		expect(allNames.every((name) => !name.includes('://'))).toBe(true);
		// info call id 不变（call/result 配对不受影响）
		const toolMessage = messages.find((message) => message.role === 'tool');
		expect(
			contentBlocks(toolMessage).some(
				(block) => block.toolCallId === 'call-1' && block.toolName === 'memory_search',
			),
		).toBe(true);
	});

	it('普通工具名原样保留（零拷贝语义不受影响）', () => {
		const content = JSON.stringify({
			_asyncAssistant: 1,
			v: 1,
			parts: [
				{
					type: 'tool',
					toolUseId: 'c1',
					name: 'plain_tool',
					args: {},
					result: 'r',
					success: true,
					step: 0,
				},
			],
		});
		const messages = buildAssistantModelMessages(content);
		const toolMessage = messages.find((message) => message.role === 'tool');
		expect(contentBlocks(toolMessage)[0]?.toolName).toBe('plain_tool');
	});
});