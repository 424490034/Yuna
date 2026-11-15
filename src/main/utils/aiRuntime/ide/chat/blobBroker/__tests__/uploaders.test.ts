/**
 * blobBroker/uploaders 测试 — 自托管与匿名上传器的请求形态与失败回退。
 */

import { createSelfHostedUploader } from '../uploaders-self-hosted';
import { createAnonymousUploader } from '../uploaders-anonymous';
import type { UrlUploadInput } from '../types';

/** 测试上传入参 */
const INPUT: UrlUploadInput = {
	bytes: Buffer.from('hello uploader'),
	mimeType: 'image/png',
	extension: 'png',
	filename: 'a.png',
};

describe('blobBroker uploaders', () => {
	it('自托管上传器发送 Bearer 令牌与自定义字段名，并解析嵌套 URL', async () => {
		const seen: { url?: string; authorization?: string; field?: string } = {};
		const fetchImpl = jest.fn(async (input: string | URL, init?: RequestInit) => {
			seen.url = String(input);
			const headers = (init?.headers ?? {}) as Record<string, string>;
			seen.authorization = headers.Authorization;
			const form = init?.body as FormData;
			seen.field = form.has('image') ? 'image' : '';
			return {
				ok: true,
				status: 200,
				text: async () => JSON.stringify({ data: { url: 'https://cdn.example/x.png' } }),
			} as Response;
		}) as unknown as typeof globalThis.fetch;
		const uploader = createSelfHostedUploader(
			{ endpoint: 'https://upload.example/api', token: 'abc', fieldName: 'image' },
			{ fetchImpl },
		);
		const result = await uploader?.upload(INPUT);
		expect(seen.url).toBe('https://upload.example/api');
		expect(seen.authorization).toBe('Bearer abc');
		expect(seen.field).toBe('image');
		expect(result).toEqual({ url: 'https://cdn.example/x.png', bytes: INPUT.bytes.length });
	});

	it('自托管端点非法时不创建上传器', () => {
		expect(
			createSelfHostedUploader({ endpoint: 'ftp://x', token: '', fieldName: 'file' }),
		).toBeNull();
		expect(
			createSelfHostedUploader({ endpoint: 'https://user:pass@x', token: '', fieldName: 'file' }),
		).toBeNull();
	});

	it('匿名上传器接受纯文本 URL 响应', async () => {
		const fetchImpl = jest.fn(async () => ({
			ok: true,
			status: 200,
			text: async () => 'https://anon.example/abc.png\n',
		})) as unknown as typeof globalThis.fetch;
		const uploader = createAnonymousUploader({
			endpoint: 'https://anon.example',
			fetchImpl,
		});
		await expect(uploader.upload(INPUT)).resolves.toEqual({
			url: 'https://anon.example/abc.png',
			bytes: INPUT.bytes.length,
		});
	});

	it('匿名上传失败返回 null', async () => {
		const fetchImpl = jest.fn(async () => ({
			ok: false,
			status: 500,
			body: null,
		})) as unknown as typeof globalThis.fetch;
		const uploader = createAnonymousUploader({
			endpoint: 'https://anon.example',
			fetchImpl,
		});
		await expect(uploader.upload(INPUT)).resolves.toBeNull();
	});

	it('上传器透传外部中止信号并返回 null', async () => {
		const controller = new AbortController();
		let seenSignal: AbortSignal | undefined;
		const fetchImpl = jest.fn(
			(_input: string | URL, init?: RequestInit) =>
				new Promise<Response>((_resolve, reject) => {
					seenSignal = init?.signal ?? undefined;
					init?.signal?.addEventListener(
						'abort',
						() => {
							const error = new Error('aborted');
							error.name = 'AbortError';
							reject(error);
						},
						{ once: true },
					);
				}),
		) as unknown as typeof globalThis.fetch;
		const uploader = createAnonymousUploader({
			endpoint: 'https://anon.example',
			fetchImpl,
		});
		const pending = uploader.upload({ ...INPUT, signal: controller.signal });
		controller.abort();
		await expect(pending).resolves.toBeNull();
		expect(seenSignal?.aborted).toBe(true);
	});
});
