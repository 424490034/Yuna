/**
 * @jest-environment node
 */
// info streamErrorFlags 单元测试 — 错误分类结构化标志位
// info 覆盖：usage-limit / auth / validation / rate-limit / retryable 五类 flag 判定

import { buildStreamErrorFlags } from '../streamErrorFlags';

describe('buildStreamErrorFlags（结构化分类标志）', () => {
	it('用量上限（usage limit / quota exceeded）→ usageLimit', () => {
		expect(buildStreamErrorFlags('You exceeded your current quota, usage limit reached')).toEqual(
			{ usageLimit: true }
		);
	});

	it('认证失败（401/403/invalid api key）→ authError', () => {
		expect(buildStreamErrorFlags('HTTP 401: Invalid API key provided')).toEqual({
			authError: true,
		});
	});

	it('限流（rate limit / 429）→ rateLimited', () => {
		expect(buildStreamErrorFlags('HTTP 429: rate limit exceeded, please retry')).toEqual({
			rateLimited: true,
		});
	});

	it('参数校验拒绝（invalid request / unsupported parameter）→ validation', () => {
		expect(
			buildStreamErrorFlags("Unsupported parameter: 'temperature' is not supported")
		).toEqual({ validation: true });
	});

	it('普通错误 → 空标志', () => {
		expect(buildStreamErrorFlags('stream aborted by provider')).toEqual({});
	});

	it('空/非字符串输入 → 空标志（容错）', () => {
		expect(buildStreamErrorFlags('')).toEqual({});
		expect(buildStreamErrorFlags(undefined)).toEqual({});
	});
});
