/**
 * blobBroker/uploaders 测试 — 自托管与匿名上传器的请求形态与失败回退。
 */

import { createSelfHostedUploader } from '../uploaders-self-hosted';
import { resolveSelfHostedEndpoint } from '../endpointPolicy';
import { resolveSelfHostedEndpointForNetwork } from '../endpointNetworkPolicy';
import { createAnonymousUploader } from '../uploaders-anonymous';
import type { UrlUploadInput } from '../types';

/** 测试 DNS：公网地址 */
const PUBLIC_LOOKUP = async () => [{ address: '93.184.216.34' }];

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
			{ fetchImpl, lookupFn: PUBLIC_LOOKUP },
		);
		const result = await uploader?.upload(INPUT);
		expect(seen.url).toBe('https://upload.example/api');
		expect(seen.authorization).toBe('Bearer abc');
		expect(seen.field).toBe('image');
		expect(result).toEqual({ url: 'https://cdn.example/x.png', bytes: INPUT.bytes.length });
	});

	it('自托管端点未配置时不创建上传器', () => {
		expect(
			createSelfHostedUploader({ endpoint: '', token: '', fieldName: 'file' }),
		).toBeNull();
	});

	it('自托管端点非法时返回带原因的占位上传器', async () => {
		const scheme = createSelfHostedUploader({
			endpoint: 'ftp://x',
			token: '',
			fieldName: 'file',
		});
		expect(scheme?.unavailableReason).toBe('invalid-protocol');
		await expect(scheme?.upload(INPUT)).resolves.toBeNull();
		const credentials = createSelfHostedUploader({
			endpoint: 'https://user:pass@x',
			token: '',
			fieldName: 'file',
		});
		expect(credentials?.unavailableReason).toBe('credentials-in-url');
	});

	it('自托管端点按协议与网段执行地址策略', () => {
		/** 端点与期望结论（reason 为空表示允许） */
		const cases: Array<[string, string | null]> = [
			['https://upload.example/api', null],
			['https://8.8.8.8/upload', null],
			['https://[2606:4700:4700::1111]/upload', null],
			['http://127.0.0.1:8080/upload', null],
			['http://localhost:8080/upload', null],
			['http://[::1]:8080/upload', null],
			['http://[::ffff:127.0.0.1]/upload', null],
			['https://[::ffff:8.8.8.8]/upload', null],
			['https://127.0.0.1/upload', 'loopback-https'],
			['https://[::1]/upload', 'loopback-https'],
			['http://upload.example/upload', 'insecure-http'],
			['http://10.0.0.1/upload', 'insecure-http'],
			['https://10.0.0.1/upload', 'private-address'],
			['https://172.16.0.1/upload', 'private-address'],
			['https://172.31.255.255/upload', 'private-address'],
			['https://172.32.0.1/upload', null],
			['https://192.168.1.1/upload', 'private-address'],
			['https://100.64.0.1/upload', 'private-address'],
			['https://100.127.255.255/upload', 'private-address'],
			['https://100.128.0.1/upload', null],
			['https://169.254.10.10/upload', 'private-address'],
			['https://0.0.0.0/upload', 'unspecified-address'],
			['https://[::]/upload', 'unspecified-address'],
			['https://[fe80::1]/upload', 'link-local-address'],
			['https://[fc00::1]/upload', 'private-address'],
			['https://[::ffff:192.168.1.1]/upload', 'private-address'],
			['https://[::ffff:127.0.0.1]/upload', 'loopback-https'],
			['ftp://upload.example/upload', 'invalid-protocol'],
			['https://user:pass@upload.example/upload', 'credentials-in-url'],
			['not a url', 'invalid-url'],
			['', 'not-configured'],
		];
		for (const [endpoint, reason] of cases) {
			const resolved = resolveSelfHostedEndpoint(endpoint);
			if (reason === null) {
				expect(resolved).toEqual({
					ok: true,
					url: expect.any(String),
				});
			} else {
				expect(resolved).toEqual({ ok: false, reason });
			}
		}
	});

	it('匿名上传器发送 User-Agent 并接受纯文本 URL 响应', async () => {
		let seenUserAgent: string | undefined;
		const fetchImpl = jest.fn(async (_input: string | URL, init?: RequestInit) => {
			const headers = (init?.headers ?? {}) as Record<string, string>;
			seenUserAgent = headers['User-Agent'];
			return {
				ok: true,
				status: 200,
				text: async () => 'https://anon.example/abc.png\n',
			} as Response;
		}) as unknown as typeof globalThis.fetch;
		const uploader = createAnonymousUploader({
			endpoint: 'https://anon.example',
			fetchImpl,
			lookupFn: PUBLIC_LOOKUP,
		});
		await expect(uploader.upload(INPUT)).resolves.toEqual({
			url: 'https://anon.example/abc.png',
			bytes: INPUT.bytes.length,
		});
		expect(seenUserAgent).toBe('yuna-blob-broker/1.0');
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
			lookupFn: PUBLIC_LOOKUP,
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
			lookupFn: PUBLIC_LOOKUP,
		});
		const pending = uploader.upload({ ...INPUT, signal: controller.signal });
		// info 等待 DNS 校验与 fetch 进入监听后再中止，验证信号透传
		await new Promise((resolve) => setTimeout(resolve, 0));
		controller.abort();
		await expect(pending).resolves.toBeNull();
		expect(seenSignal?.aborted).toBe(true);
	});

	it('DNS 解析后拒绝私网/回环地址（https），http 仅允许回环', async () => {
		const privateLookup = async () => [{ address: '10.0.0.8' }];
		await expect(
			resolveSelfHostedEndpointForNetwork({
				endpoint: 'https://upload.example/api',
				lookupFn: privateLookup,
			}),
		).resolves.toEqual({ ok: false, reason: 'dns-private-address' });

		const loopbackLookup = async () => [{ address: '127.0.0.1' }];
		await expect(
			resolveSelfHostedEndpointForNetwork({
				endpoint: 'https://upload.example/api',
				lookupFn: loopbackLookup,
			}),
		).resolves.toEqual({ ok: false, reason: 'dns-loopback-https' });
		await expect(
			resolveSelfHostedEndpointForNetwork({
				endpoint: 'http://upload.example/api',
				lookupFn: loopbackLookup,
			}),
		).resolves.toMatchObject({ ok: true });
	});

	it('自托管上传在 DNS 解析到私网时不发出请求', async () => {
		const fetchImpl = jest.fn() as unknown as typeof globalThis.fetch;
		const uploader = createSelfHostedUploader(
			{ endpoint: 'https://upload.example/api', token: '', fieldName: 'file' },
			{ fetchImpl, lookupFn: async () => [{ address: '192.168.1.9' }] },
		);
		await expect(uploader?.upload(INPUT)).resolves.toBeNull();
		expect(fetchImpl).not.toHaveBeenCalled();
	});
});
