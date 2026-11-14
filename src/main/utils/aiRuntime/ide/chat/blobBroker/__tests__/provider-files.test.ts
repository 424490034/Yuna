/**
 * blobBroker/provider-files 测试 — OpenAI / Anthropic Files API 请求形态与降级。
 */

import {
	createProviderFileUploader,
	resolveProviderFileProvider,
} from '../provider-files';
import type { BlobBrokerProviderContext } from '../types';

/** OpenAI 官方上下文 */
const OPENAI_PROVIDER: BlobBrokerProviderContext = {
	apiProtocol: 'openai-responses',
	vendorId: 'openai',
	baseUrl: 'https://api.openai.com/v1',
	apiKey: 'sk-test',
};

/** Anthropic 官方上下文 */
const ANTHROPIC_PROVIDER: BlobBrokerProviderContext = {
	apiProtocol: 'anthropic-messages',
	vendorId: 'anthropic',
	baseUrl: 'https://api.anthropic.com',
	apiKey: 'sk-ant-api03-test',
};

/** 测试图片字节 */
const IMAGE_BYTES = Buffer.from('hello');

describe('blobBroker provider files', () => {
	it('识别官方 OpenAI Responses 与 Anthropic Messages', () => {
		expect(resolveProviderFileProvider(OPENAI_PROVIDER)).toBe('openai');
		expect(resolveProviderFileProvider(ANTHROPIC_PROVIDER)).toBe('anthropic');
		expect(
			resolveProviderFileProvider({
				...OPENAI_PROVIDER,
				baseUrl: 'https://proxy.example/v1',
			}),
		).toBeNull();
	});

	it('OpenAI 上传使用 purpose=vision 与 Bearer 头', async () => {
		const seen: { url?: string; authorization?: string; purpose?: string } = {};
		const fetchImpl = jest.fn(async (input: string | URL, init?: RequestInit) => {
			seen.url = String(input);
			const headers = (init?.headers ?? {}) as Record<string, string>;
			seen.authorization = headers.Authorization;
			const form = init?.body as FormData;
			seen.purpose = String(form.get('purpose'));
			return {
				ok: true,
				status: 200,
				json: async () => ({ id: 'file-abc', bytes: 5, status: 'processed' }),
			} as Response;
		}) as unknown as typeof globalThis.fetch;
		const uploader = createProviderFileUploader({ fetchImpl });
		const result = await uploader.upload({
			provider: OPENAI_PROVIDER,
			bytes: IMAGE_BYTES,
			mimeType: 'image/png',
			filename: 'a.png',
		});
		expect(seen.url).toBe('https://api.openai.com/v1/files');
		expect(seen.authorization).toBe('Bearer sk-test');
		expect(seen.purpose).toBe('vision');
		expect(result).toEqual({ provider: 'openai', fileId: 'file-abc', bytes: 5 });
	});

	it('Anthropic 上传使用 x-api-key 与 files beta 头', async () => {
		const seen: { url?: string; apiKey?: string; beta?: string } = {};
		const fetchImpl = jest.fn(async (input: string | URL, init?: RequestInit) => {
			seen.url = String(input);
			const headers = (init?.headers ?? {}) as Record<string, string>;
			seen.apiKey = headers['x-api-key'];
			seen.beta = headers['anthropic-beta'];
			return {
				ok: true,
				status: 200,
				json: async () => ({
					id: 'file-ant',
					mime_type: 'image/png',
					size_bytes: 5,
				}),
			} as Response;
		}) as unknown as typeof globalThis.fetch;
		const uploader = createProviderFileUploader({ fetchImpl });
		const result = await uploader.upload({
			provider: ANTHROPIC_PROVIDER,
			bytes: IMAGE_BYTES,
			mimeType: 'image/png',
			filename: 'a.png',
		});
		expect(seen.url).toBe('https://api.anthropic.com/v1/files');
		expect(seen.apiKey).toBe('sk-ant-api03-test');
		expect(seen.beta).toBe('files-api-2025-04-14');
		expect(result).toEqual({ provider: 'anthropic', fileId: 'file-ant', bytes: 5 });
	});

	it('非官方端点不上传', async () => {
		const fetchImpl = jest.fn() as unknown as typeof globalThis.fetch;
		const uploader = createProviderFileUploader({ fetchImpl });
		const result = await uploader.upload({
			provider: { ...OPENAI_PROVIDER, baseUrl: 'https://proxy.example/v1' },
			bytes: IMAGE_BYTES,
			mimeType: 'image/png',
			filename: 'a.png',
		});
		expect(result).toBeNull();
		expect(fetchImpl).not.toHaveBeenCalled();
	});

	it('HTTP 失败返回 null', async () => {
		const fetchImpl = jest.fn(
			async () => ({ ok: false, status: 500, body: null }) as Response,
		) as unknown as typeof globalThis.fetch;
		const uploader = createProviderFileUploader({ fetchImpl });
		const result = await uploader.upload({
			provider: OPENAI_PROVIDER,
			bytes: IMAGE_BYTES,
			mimeType: 'image/png',
			filename: 'a.png',
		});
		expect(result).toBeNull();
	});
});
