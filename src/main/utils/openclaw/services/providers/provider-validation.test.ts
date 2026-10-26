/**
 * @jest-environment node
 */
// info Provider API Key 验证单测
// info 覆盖：探测 URL 的 /v1 规范化、真实 modelId 透传、404 空响应文案增强

import { jest } from '@jest/globals';

// info 注入式 fetch 记录（jest.mock 工厂提升要求以 mock 前缀命名）
const mockFetch = jest.fn<(url: string, init?: RequestInit) => Promise<unknown>>();

jest.mock('../../utils/proxy-fetch', () => ({
	proxyAwareFetch: (url: string, init?: RequestInit) => mockFetch(url, init),
}));

import { validateApiKeyWithProvider } from './provider-validation';

/** 构造 2xx JSON 响应桩 */
function okJson(data: unknown) {
	return {
		status: 200,
		json: async () => data,
		text: async () => JSON.stringify(data),
	};
}

/** 构造错误状态响应桩（body 可为对象或字符串） */
function errorResponse(status: number, body: unknown = {}) {
	return {
		status,
		json: async () => body,
		text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
	};
}

/** 读取某次 fetch 调用的请求体 JSON（非 POST 返回 null） */
function readBody(call: unknown[]): Record<string, unknown> | null {
	const init = call[1] as { body?: string } | undefined;
	if (!init?.body) return null;
	return JSON.parse(init.body) as Record<string, unknown>;
}

beforeEach(() => {
	mockFetch.mockReset();
});

describe('validateApiKeyWithProvider（探测 URL /v1 规范化，与运行时端点策略对齐）', () => {
	it('openai-completions 裸域名 baseUrl → /models 探测自动补 /v1', async () => {
		mockFetch.mockResolvedValue(okJson({ data: [{ id: 'gpt-test' }] }));

		const result = await validateApiKeyWithProvider('custom', 'sk-test', {
			baseUrl: 'https://relay.example.com',
			apiProtocol: 'openai-completions',
		});

		expect(result.valid).toBe(true);
		expect(mockFetch).toHaveBeenCalledTimes(1);
		expect(String(mockFetch.mock.calls[0]?.[0])).toBe(
			'https://relay.example.com/v1/models?limit=1'
		);
	});

	it('已含 /v1 版本段 → 不重复补', async () => {
		mockFetch.mockResolvedValue(okJson({ data: [{ id: 'deepseek-chat' }] }));

		await validateApiKeyWithProvider('custom', 'sk-test', {
			baseUrl: 'https://api.deepseek.com/v1/',
			apiProtocol: 'openai-completions',
		});

		expect(String(mockFetch.mock.calls[0]?.[0])).toBe(
			'https://api.deepseek.com/v1/models?limit=1'
		);
	});

	it('openai-responses 裸域名且 /models 404 → 回退探测 URL 同样补 /v1', async () => {
		mockFetch
			.mockResolvedValueOnce(errorResponse(404))
			.mockResolvedValueOnce(okJson({}));

		const result = await validateApiKeyWithProvider('custom', 'sk-test', {
			baseUrl: 'https://relay.example.com',
			apiProtocol: 'openai-responses',
		});

		expect(result.valid).toBe(true);
		expect(mockFetch).toHaveBeenCalledTimes(2);
		expect(String(mockFetch.mock.calls[1]?.[0])).toBe(
			'https://relay.example.com/v1/responses'
		);
	});
});

describe('validateApiKeyWithProvider（真实 modelId 透传探测）', () => {
	it('openai 回退探测携带调用方传入的 modelId（不再固定假模型）', async () => {
		mockFetch
			.mockResolvedValueOnce(errorResponse(404))
			.mockResolvedValueOnce(okJson({}));

		await validateApiKeyWithProvider('custom', 'sk-test', {
			baseUrl: 'https://api.example.com/v1',
			apiProtocol: 'openai-completions',
			modelId: 'my-real-model',
		});

		const body = readBody(mockFetch.mock.calls[1] ?? []);
		expect(body?.model).toBe('my-real-model');
	});

	it('anthropic /models 404 回退 /messages 探测携带真实 modelId', async () => {
		mockFetch
			.mockResolvedValueOnce(errorResponse(404))
			.mockResolvedValueOnce(okJson({}));

		const result = await validateApiKeyWithProvider('anthropic', 'sk-ant', {
			baseUrl: 'https://api.anthropic.com/v1',
			apiProtocol: 'anthropic-messages',
			modelId: 'claude-real-model',
		});

		expect(result.valid).toBe(true);
		expect(String(mockFetch.mock.calls[1]?.[0])).toBe(
			'https://api.anthropic.com/v1/messages'
		);
		const body = readBody(mockFetch.mock.calls[1] ?? []);
		expect(body?.model).toBe('claude-real-model');
	});
});

describe('validateApiKeyWithProvider（404 空响应文案增强）', () => {
	it('两连 404 且响应体为空 → 错误文案包含 Base URL 排查提示', async () => {
		mockFetch
			.mockResolvedValueOnce(errorResponse(404))
			.mockResolvedValueOnce(errorResponse(404));

		const result = await validateApiKeyWithProvider('custom', 'sk-test', {
			baseUrl: 'https://relay.example.com/typo',
			apiProtocol: 'openai-completions',
		});

		expect(result.valid).toBe(false);
		expect(result.error).toContain('404');
		expect(result.error).toContain('Base URL');
	});

	it('404 且响应体携带明确消息 → 保留原始消息（不覆盖网关错误详情）', async () => {
		mockFetch
			.mockResolvedValueOnce(errorResponse(404))
			.mockResolvedValueOnce(
				errorResponse(404, {
					error: { message: 'model not found: xxx' },
				})
			);

		const result = await validateApiKeyWithProvider('custom', 'sk-test', {
			baseUrl: 'https://api.example.com/v1',
			apiProtocol: 'openai-completions',
			modelId: 'xxx',
		});

		expect(result.valid).toBe(false);
		expect(result.error).toBe('model not found: xxx');
	});
});
