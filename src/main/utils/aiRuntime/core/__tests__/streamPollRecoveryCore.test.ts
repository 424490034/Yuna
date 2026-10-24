/**
 * @jest-environment node
 */
// info streamPollRecoveryCore 单元测试 — 流断后台轮询恢复（纯判定函数）
// info 覆盖：恢复可行性判定（流已带 id + 首事件已到 + 异常）；响应体解析为恢复结果

import {
	shouldPollForRecovery,
	parsePolledResponse,
	type PolledResponsesResult,
} from '../streamPollRecoveryCore';

describe('shouldPollForRecovery（恢复可行性判定）', () => {
	it('流已带响应 id 且异常在首事件后 → 可恢复', () => {
		expect(shouldPollForRecovery('resp_1', true)).toBe(true);
	});

	it('无响应 id（首事件未到，服务端未受理）→ 不可恢复', () => {
		expect(shouldPollForRecovery(undefined, true)).toBe(false);
	});

	it('首事件未到即断（服务端可能未受理）→ 不轮询', () => {
		expect(shouldPollForRecovery('resp_1', false)).toBe(false);
	});
});

describe('parsePolledResponse（轮询响应解析）', () => {
	it('completed 响应 → 解析为恢复结果（输出文本/usage）', () => {
		const body: PolledResponsesResult = {
			id: 'resp_1',
			status: 'completed',
			output_text: '最终答案',
			output: [
				{ type: 'message', content: [{ type: 'output_text', text: '最终答案' }] },
			],
			usage: { input_tokens: 10, output_tokens: 5 },
		};
		const parsed = parsePolledResponse(body);
		expect(parsed).not.toBeNull();
		expect(parsed?.text).toBe('最终答案');
		expect(parsed?.finishReason).toBe('stop');
	});

	it('in_progress/failed 状态 → 不可恢复（null）', () => {
		expect(parsePolledResponse({ id: 'r', status: 'in_progress' })).toBeNull();
		expect(parsePolledResponse({ id: 'r', status: 'failed' })).toBeNull();
	});

	it('输出为空（仅有 thinking）→ 空文本 + stop', () => {
		const parsed = parsePolledResponse({ id: 'r', status: 'completed', output: [] });
		expect(parsed?.text).toBe('');
	});
});
