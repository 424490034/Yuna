/**
 * providerFileReferenceCore 测试 — 占位 URL 改写与无占位直通。
 */

import {
	ANTHROPIC_FILES_BETA,
	createProviderFileReferenceFetch,
	makeProviderFileMarker,
	parseProviderFileMarker,
	rewriteProviderFileRequestBody,
} from '../providerFileReferenceCore';

describe('providerFileReferenceCore', () => {
	it('占位 URL 可往返解析', () => {
		const marker = makeProviderFileMarker('openai', 'file-abc');
		expect(parseProviderFileMarker(marker)).toEqual({
			provider: 'openai',
			fileId: 'file-abc',
		});
		expect(parseProviderFileMarker('https://cdn.example/a.png')).toBeNull();
	});

	it('OpenAI input_image 改写为 file_id', () => {
		const marker = makeProviderFileMarker('openai', 'file-abc');
		const body = JSON.stringify({
			input: [
				{
					role: 'user',
					content: [{ type: 'input_image', image_url: marker }],
				},
			],
		});
		const result = rewriteProviderFileRequestBody(body);
		expect(result.changed).toBe(true);
		const parsed = JSON.parse(result.body) as {
			input: Array<{ content: Array<Record<string, unknown>> }>;
		};
		expect(parsed.input[0].content[0]).toEqual({
			type: 'input_image',
			file_id: 'file-abc',
		});
		expect(result.needsAnthropicFilesBeta).toBe(false);
	});

	it('Anthropic image source 改写为 file 并标记 beta', () => {
		const marker = makeProviderFileMarker('anthropic', 'file-ant');
		const body = JSON.stringify({
			messages: [
				{
					role: 'user',
					content: [
						{ type: 'image', source: { type: 'url', url: marker } },
					],
				},
			],
		});
		const result = rewriteProviderFileRequestBody(body);
		expect(result.changed).toBe(true);
		expect(result.needsAnthropicFilesBeta).toBe(true);
		const parsed = JSON.parse(result.body) as {
			messages: Array<{ content: Array<Record<string, unknown>> }>;
		};
		expect(parsed.messages[0].content[0]).toEqual({
			type: 'image',
			source: { type: 'file', file_id: 'file-ant' },
		});
	});

	it('无占位 URL 时请求体原样返回', () => {
		const body = JSON.stringify({ input: [{ type: 'input_text', text: 'hi' }] });
		const result = rewriteProviderFileRequestBody(body);
		expect(result.changed).toBe(false);
		expect(result.body).toBe(body);
	});

	it('fetch 包装在占位请求上追加 Anthropic beta 头', async () => {
		const marker = makeProviderFileMarker('anthropic', 'file-ant');
		const seen: { beta?: string; body?: unknown } = {};
		const base = jest.fn(async (_input: string | URL | Request, init?: RequestInit) => {
			const headers = new Headers(init?.headers);
			seen.beta = headers.get('anthropic-beta') ?? undefined;
			seen.body = init?.body;
			return { ok: true, status: 200 } as Response;
		});
		const fetchImpl = createProviderFileReferenceFetch(base);
		await fetchImpl('https://api.anthropic.com/v1/messages', {
			method: 'POST',
			headers: { 'anthropic-beta': 'prompt-caching-2024-07-31' },
			body: JSON.stringify({
				messages: [
					{
						role: 'user',
						content: [
							{ type: 'image', source: { type: 'url', url: marker } },
						],
					},
				],
			}),
		});
		expect(seen.beta).toBe(`prompt-caching-2024-07-31,${ANTHROPIC_FILES_BETA}`);
	});
});
