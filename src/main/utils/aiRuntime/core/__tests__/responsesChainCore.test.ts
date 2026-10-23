/**
 * @jest-environment node
 */
// info responsesChainCore 单元测试 — Responses API previous_response_id 链式续接纯函数
// info 覆盖：链可续时增量 input；历史被改写时断链全量；stale 错误识别与计数禁用

import {
	OPENAI_RESPONSES_CHAIN_STALE_FAILURE_LIMIT,
	buildChainedResponsesInput,
	isStalePreviousResponseError,
	registerChainStaleFailure,
	shouldResumeChain,
	type ResponsesChainState,
} from '../responsesChainCore';

describe('isStalePreviousResponseError（链失效错误识别）', () => {
	it('previous_response_not_found 错误码 → 识别', () => {
		const err = Object.assign(new Error('Previous response not found'), {
			code: 'previous_response_not_found',
		});
		expect(isStalePreviousResponseError(err)).toBe(true);
	});

	it('消息形态 previous response invalid/expired/unsupported → 识别', () => {
		for (const message of [
			'Unsupported parameter: previous_response_id',
			'previous response expired',
			'Invalid previous_response_id: resp_x',
		]) {
			expect(isStalePreviousResponseError(new Error(message))).toBe(true);
		}
	});

	it('无关错误 → 不识别', () => {
		expect(isStalePreviousResponseError(new Error('rate limit exceeded'))).toBe(false);
		expect(isStalePreviousResponseError(new Error('context length exceeded'))).toBe(false);
	});
});

describe('shouldResumeChain（链可续判定）', () => {
	it('未禁用 + 有上一响应 id + 追加轮历史未被改写 → 可续', () => {
		const chain: ResponsesChainState = {
			disabled: false,
			lastResponseId: 'resp_1',
			lastInputCount: 4,
			lastResponseItemCount: 2,
			staleFailures: 0,
		};
		expect(shouldResumeChain(chain, 4)).toBe(true);
	});

	it('历史被改写（输入数变少）→ 断链全量重放', () => {
		const chain: ResponsesChainState = {
			disabled: false,
			lastResponseId: 'resp_1',
			lastInputCount: 4,
			lastResponseItemCount: 2,
			staleFailures: 0,
		};
		expect(shouldResumeChain(chain, 2)).toBe(false);
	});

	it('连续 stale 达上限 → 永久禁用', () => {
		const chain: ResponsesChainState = {
			disabled: false,
			lastResponseId: 'resp_1',
			lastInputCount: 4,
			lastResponseItemCount: 2,
			staleFailures: OPENAI_RESPONSES_CHAIN_STALE_FAILURE_LIMIT - 1,
		};
		registerChainStaleFailure(chain);
		expect(chain.disabled).toBe(true);
		expect(shouldResumeChain(chain, 4)).toBe(false);
	});
});

describe('buildChainedResponsesInput（增量/全量输入构造）', () => {
	const fullInput = [
		{ role: 'user', content: [{ type: 'input_text', text: 'q1' }] },
		{ role: 'assistant', content: [{ type: 'output_text', text: 'a1' }] },
		{ role: 'user', content: [{ type: 'input_text', text: 'q2' }] },
	];

	it('可续链 → 仅发增量（截去已上报的前缀）', () => {
		const chain: ResponsesChainState = {
			disabled: false,
			lastResponseId: 'resp_1',
			lastInputCount: 2,
			lastResponseItemCount: 1,
			staleFailures: 0,
		};
		const result = buildChainedResponsesInput(fullInput, chain);
		expect(result).not.toBeNull();
		expect(result?.previousResponseId).toBe('resp_1');
		expect(result?.input).toEqual([fullInput[2]]);
	});

	it('历史被改写 → 全量重放（previousResponseId 置空）', () => {
		const chain: ResponsesChainState = {
			disabled: false,
			lastResponseId: 'resp_1',
			lastInputCount: 10,
			lastResponseItemCount: 1,
			staleFailures: 0,
		};
		const result = buildChainedResponsesInput(fullInput, chain);
		expect(result).toEqual({ input: fullInput, previousResponseId: undefined });
	});
});
