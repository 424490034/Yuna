/**
 * @jest-environment node
 */
// info toolCallHistoryCore 单元测试 — 工具调用历史规范化（跨供应商重放 400 防护）
// info 覆盖：非法 id 字符替换与 64 上限；重复 id _dupN 去重 + result 同步重写；坏工具连同 result 剔除

import {
	MAX_TOOL_CALL_ID_LENGTH,
	normalizeToolCallId,
	isValidToolCallId,
	responsesCallComponent,
	sanitizeToolCallHistory,
} from '../toolCallHistoryCore';
import type { LanguageModelV3Prompt } from '@ai-sdk/provider';

/** 构造 assistant 工具调用消息 */
function assistantToolCall(toolCallId: string, toolName = 'read') {
	return {
		role: 'assistant',
		content: [{ type: 'tool-call', toolCallId, toolName, input: {} }],
	} as unknown as LanguageModelV3Prompt[number];
}

/** 构造 tool 结果消息 */
function toolResult(toolCallId: string, output = 'ok') {
	return {
		role: 'tool',
		content: [{ type: 'tool-result', toolCallId, output }],
	} as unknown as LanguageModelV3Prompt[number];
}

describe('normalizeToolCallId / isValidToolCallId（ID 规范化）', () => {
	it('非法字符替换为下划线并钳制 64 上限', () => {
		expect(normalizeToolCallId('call|abc')).toBe('call_abc');
		const long = `call_${'x'.repeat(100)}`;
		expect(normalizeToolCallId(long)).toHaveLength(MAX_TOOL_CALL_ID_LENGTH);
	});

	it('合法 id 原样通过', () => {
		expect(isValidToolCallId('call_abc-123')).toBe(true);
		expect(isValidToolCallId('call|abc')).toBe(false);
		expect(isValidToolCallId('')).toBe(false);
	});

	it('Responses 复合 id 提取 call 分量', () => {
		expect(responsesCallComponent('call_X|fc_Y')).toBe('call_X');
		expect(responsesCallComponent('call_X')).toBe('call_X');
	});
});

describe('sanitizeToolCallHistory（历史清洗）', () => {
	it('非法 id → 规范化并同步重写配对 tool-result', () => {
		const prompt = [assistantToolCall('call|a'), toolResult('call|a')];
		const out = sanitizeToolCallHistory(prompt);
		const assistant = out[0] as { content: Array<{ toolCallId: string }> };
		const result = out[1] as { content: Array<{ toolCallId: string }> };
		expect(assistant.content[0].toolCallId).toBe('call_a');
		expect(result.content[0].toolCallId).toBe('call_a');
	});

	it('同轮重复 id → _dupN 后缀去重，各 result 同步重写（防 Anthropic 拒绝重复调用）', () => {
		const prompt = [
			assistantToolCall('call_1'),
			toolResult('call_1', 'first'),
			assistantToolCall('call_1', 'write'),
			toolResult('call_1', 'second'),
		];
		const out = sanitizeToolCallHistory(prompt);
		const ids = out
			.filter((m) => (m as { role: string }).role === 'assistant')
			.flatMap((m) => (m as { content: Array<{ toolCallId: string }> }).content)
			.map((c) => c.toolCallId);
		expect(ids[0]).toBe('call_1');
		expect(ids[1]).not.toBe('call_1');
		expect(ids[1]).toMatch(/^call_1/);
		// info result 侧同步：两条 result 分别对应两个不同 id
		const resultIds = out
			.filter((m) => (m as { role: string }).role === 'tool')
			.flatMap((m) => (m as { content: Array<{ toolCallId: string }> }).content)
			.map((c) => c.toolCallId);
		expect(resultIds).toEqual(ids);
	});

	it('无 result 的坏工具调用（空 id）→ 连同配对剔除；健康对保留', () => {
		const prompt = [
			assistantToolCall(''),
			toolResult(''),
			assistantToolCall('call_ok'),
			toolResult('call_ok'),
		];
		const out = sanitizeToolCallHistory(prompt);
		const assistantBlocks = out
			.filter((m) => (m as { role: string }).role === 'assistant')
			.flatMap((m) => (m as { content: Array<{ toolCallId?: string }> }).content);
		expect(assistantBlocks).toHaveLength(1);
		expect(assistantBlocks[0].toolCallId).toBe('call_ok');
	});

	it('健康历史原样返回（引用相等，零拷贝快速路径）', () => {
		const prompt = [assistantToolCall('call_1'), toolResult('call_1')];
		expect(sanitizeToolCallHistory(prompt)).toBe(prompt);
	});

	it('超长 Responses 复合 id（call|item 超 64）→ 规范化为 call 分量并同步 result', () => {
		const composite = `call_${'a'.repeat(70)}|fc_${'b'.repeat(70)}`;
		const prompt = [assistantToolCall(composite), toolResult(composite)];
		const out = sanitizeToolCallHistory(prompt);
		const assistant = out[0] as { content: Array<{ toolCallId: string }> };
		expect(assistant.content[0].toolCallId.length).toBeLessThanOrEqual(MAX_TOOL_CALL_ID_LENGTH);
		const result = out[1] as { content: Array<{ toolCallId: string }> };
		expect(result.content[0].toolCallId).toBe(assistant.content[0].toolCallId);
	});
});
