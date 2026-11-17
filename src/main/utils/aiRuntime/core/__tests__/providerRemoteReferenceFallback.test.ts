/**
 * providerRemoteReferenceFallback 测试 — provider 拒绝远端引用时内联回退与标记跳过。
 */

import {
	createProviderFileReferenceFetch,
	makeProviderFileMarker,
} from '../providerFileReferenceCore';
import {
	clearProviderInlineReferences,
	registerProviderInlineReference,
} from '../providerFileInlineRegistry';
import {
	clearProviderRemoteReferenceUnsupported,
	isProviderRemoteReferenceUnsupported,
	markProviderRemoteReferenceUnsupported,
} from '../providerRemoteReferenceSupport';

/** 测试原始字节 */
const RAW_BYTES = Buffer.from('pixel-bytes');
/** 测试 base64 正文 */
const BASE64 = RAW_BYTES.toString('base64');
/** 测试 data URL */
const DATA_URL = `data:image/png;base64,${BASE64}`;
/** 测试 Anthropic 请求地址 */
const ANTHROPIC_URL = 'https://api.anthropic.com/v1/messages';
/** 测试 OpenAI 请求地址 */
const OPENAI_URL = 'https://api.openai.com/v1/responses';

beforeEach(() => {
	clearProviderInlineReferences();
	clearProviderRemoteReferenceUnsupported();
});

/** 构造测试用 Response（jsdom 环境无全局 Response） */
function makeResponse(status: number, body = ''): Response {
	const ok = status >= 200 && status < 300;
	const response = {
		ok,
		status,
		clone: () => makeResponse(status, body),
		text: async () => body,
	};
	return response as unknown as Response;
}

/** 构造 Anthropic 占位请求体 */
function anthropicBody(marker: string): string {
	return JSON.stringify({
		messages: [
			{
				role: 'user',
				content: [{ type: 'image', source: { type: 'url', url: marker } }],
			},
		],
	});
}

/** 构造 OpenAI Responses 占位请求体 */
function openAiBody(marker: string): string {
	return JSON.stringify({
		input: [
			{
				role: 'user',
				content: [{ type: 'input_image', image_url: marker }],
			},
		],
	});
}

/** 读取 Anthropic 首个图片 source */
function anthropicSource(bodyText: string): Record<string, unknown> {
	const parsed = JSON.parse(bodyText) as {
		messages: Array<{ content: Array<{ source: Record<string, unknown> }> }>;
	};
	return parsed.messages[0].content[0].source;
}

describe('provider remote reference fallback', () => {
	it('未产出流式增量时还原内联 base64 重发一次并登记标记', async () => {
		const marker = makeProviderFileMarker('anthropic', 'file-ant');
		registerProviderInlineReference(marker, {
			dataUrl: DATA_URL,
			mimeType: 'image/png',
			base64: BASE64,
		});
		const bodies: string[] = [];
		const base = jest.fn(async (_input: string | URL | Request, init?: RequestInit) => {
			bodies.push(String(init?.body ?? ''));
			if (bodies.length === 1) {
				return makeResponse(422);
			}
			return makeResponse(200);
		});
		const fetchImpl = createProviderFileReferenceFetch(base, {
			providerVendorId: 'anthropic',
		});
		const response = await fetchImpl(ANTHROPIC_URL, {
			method: 'POST',
			body: anthropicBody(marker),
		});
		expect(response.status).toBe(200);
		expect(base).toHaveBeenCalledTimes(2);
		// 首轮改写为 provider 文件引用
		expect(anthropicSource(bodies[0])).toEqual({
			type: 'file',
			file_id: 'file-ant',
		});
		// 重发还原为内联 base64，且字节与原始内容一致
		const restored = anthropicSource(bodies[1]);
		expect(restored).toEqual({
			type: 'base64',
			media_type: 'image/png',
			data: BASE64,
		});
		expect(Buffer.from(String(restored.data), 'base64').equals(RAW_BYTES)).toBe(true);
		expect(isProviderRemoteReferenceUnsupported('api.anthropic.com')).toBe(true);
	});

	it('已产出流式增量时不回退重发', async () => {
		const marker = makeProviderFileMarker('openai', 'file-open');
		registerProviderInlineReference(marker, {
			dataUrl: DATA_URL,
			mimeType: 'image/png',
			base64: BASE64,
		});
		const base = jest.fn(
			async () => makeResponse(400),
		);
		const fetchImpl = createProviderFileReferenceFetch(base, {
			providerVendorId: 'openai',
			hasProducedStreamDelta: () => true,
		});
		const response = await fetchImpl(OPENAI_URL, {
			method: 'POST',
			body: openAiBody(marker),
		});
		expect(response.status).toBe(400);
		expect(base).toHaveBeenCalledTimes(1);
		expect(isProviderRemoteReferenceUnsupported('api.openai.com')).toBe(false);
	});

	it('非目标状态码且响应体未指明不支持时不回退', async () => {
		const marker = makeProviderFileMarker('openai', 'file-open');
		registerProviderInlineReference(marker, {
			dataUrl: DATA_URL,
			mimeType: 'image/png',
			base64: BASE64,
		});
		const base = jest.fn(async () => makeResponse(500));
		const fetchImpl = createProviderFileReferenceFetch(base, {
			providerVendorId: 'openai',
		});
		await fetchImpl(OPENAI_URL, { method: 'POST', body: openAiBody(marker) });
		expect(base).toHaveBeenCalledTimes(1);
	});

	it('普通 400（超窗/参数错误）不触发内联重发', async () => {
		const marker = makeProviderFileMarker('openai', 'file-open');
		registerProviderInlineReference(marker, {
			dataUrl: DATA_URL,
			mimeType: 'image/png',
			base64: BASE64,
		});
		const base = jest.fn(async () =>
			makeResponse(400, 'context_length_exceeded: maximum context length is 8192 tokens'),
		);
		const fetchImpl = createProviderFileReferenceFetch(base, {
			providerVendorId: 'openai',
		});
		await fetchImpl(OPENAI_URL, { method: 'POST', body: openAiBody(marker) });
		expect(base).toHaveBeenCalledTimes(1);
		expect(isProviderRemoteReferenceUnsupported('api.openai.com')).toBe(false);
	});

	it('图片类 400（响应体指明不支持）触发内联重发', async () => {
		const marker = makeProviderFileMarker('openai', 'file-open');
		registerProviderInlineReference(marker, {
			dataUrl: DATA_URL,
			mimeType: 'image/png',
			base64: BASE64,
		});
		const bodies: string[] = [];
		const base = jest.fn(async (_input: string | URL | Request, init?: RequestInit) => {
			bodies.push(String(init?.body ?? ''));
			if (bodies.length === 1) {
				return makeResponse(400, 'invalid image_url: remote url is not supported');
			}
			return makeResponse(200);
		});
		const fetchImpl = createProviderFileReferenceFetch(base, {
			providerVendorId: 'openai',
		});
		const response = await fetchImpl(OPENAI_URL, {
			method: 'POST',
			body: openAiBody(marker),
		});
		expect(response.status).toBe(200);
		expect(base).toHaveBeenCalledTimes(2);
		const parsed = JSON.parse(bodies[1]) as {
			input: Array<{ content: Array<{ image_url: string }> }>;
		};
		expect(parsed.input[0].content[0].image_url).toBe(DATA_URL);
	});

	it('响应体明确提及图片不支持时即使状态码非目标也回退', async () => {
		const marker = makeProviderFileMarker('openai', 'file-open');
		registerProviderInlineReference(marker, {
			dataUrl: DATA_URL,
			mimeType: 'image/png',
			base64: BASE64,
		});
		const bodies: string[] = [];
		const base = jest.fn(async (_input: string | URL | Request, init?: RequestInit) => {
			bodies.push(String(init?.body ?? ''));
			if (bodies.length === 1) {
				return makeResponse(409, 'image_url is not supported by this model');
			}
			return makeResponse(200);
		});
		const fetchImpl = createProviderFileReferenceFetch(base, {
			providerVendorId: 'openai',
		});
		const response = await fetchImpl(OPENAI_URL, {
			method: 'POST',
			body: openAiBody(marker),
		});
		expect(response.status).toBe(200);
		expect(base).toHaveBeenCalledTimes(2);
		const parsed = JSON.parse(bodies[1]) as {
			input: Array<{ content: Array<{ image_url: string }> }>;
		};
		expect(parsed.input[0].content[0].image_url).toBe(DATA_URL);
	});

	it('标记后跳过改写，请求体保持原样', async () => {
		const marker = makeProviderFileMarker('anthropic', 'file-ant');
		registerProviderInlineReference(marker, {
			dataUrl: DATA_URL,
			mimeType: 'image/png',
			base64: BASE64,
		});
		markProviderRemoteReferenceUnsupported('api.anthropic.com');
		const seen: string[] = [];
		const base = jest.fn(async (_input: string | URL | Request, init?: RequestInit) => {
			seen.push(String(init?.body ?? ''));
			return makeResponse(200);
		});
		const fetchImpl = createProviderFileReferenceFetch(base, {
			providerVendorId: 'anthropic',
		});
		const body = anthropicBody(marker);
		await fetchImpl(ANTHROPIC_URL, { method: 'POST', body });
		expect(seen[0]).toBe(body);
		expect(seen[0]).toContain('yuna-blob-file.invalid');
	});

	it('嵌套包装只重试一次（防止引用回退链循环）', async () => {
		const marker = makeProviderFileMarker('anthropic', 'file-ant');
		registerProviderInlineReference(marker, {
			dataUrl: DATA_URL,
			mimeType: 'image/png',
			base64: BASE64,
		});
		const base = jest.fn(async () => makeResponse(422));
		const inner = createProviderFileReferenceFetch(base, {
			providerVendorId: 'anthropic',
		});
		const outer = createProviderFileReferenceFetch(inner, {
			providerVendorId: 'anthropic',
		});
		const response = await outer(ANTHROPIC_URL, {
			method: 'POST',
			body: anthropicBody(marker),
		});
		expect(response.status).toBe(422);
		// info 最外层重发一次；内层看到链标记直接透传，不产生二次重发
		expect(base).toHaveBeenCalledTimes(2);
	});

	it('重发失败时返回原错误状态且不登记标记', async () => {
		const marker = makeProviderFileMarker('anthropic', 'file-ant');
		registerProviderInlineReference(marker, {
			dataUrl: DATA_URL,
			mimeType: 'image/png',
			base64: BASE64,
		});
		let calls = 0;
		const base = jest.fn(async () => {
			calls += 1;
			return calls === 1
				? makeResponse(415)
				: makeResponse(500);
		});
		const fetchImpl = createProviderFileReferenceFetch(base, {
			providerVendorId: 'anthropic',
		});
		const response = await fetchImpl(ANTHROPIC_URL, {
			method: 'POST',
			body: anthropicBody(marker),
		});
		expect(response.status).toBe(415);
		expect(calls).toBe(2);
		expect(isProviderRemoteReferenceUnsupported('api.anthropic.com')).toBe(false);
	});
});
