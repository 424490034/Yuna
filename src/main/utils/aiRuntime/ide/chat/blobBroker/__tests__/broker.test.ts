/**
 * blobBroker/broker 测试 — 改写决策、回退顺序、缓存复用与失败回退 base64。
 */

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ModelMessage } from 'ai';
import { BlobBroker } from '../broker';
import { BlobBrokerStore } from '../store';
import { DEFAULT_BLOB_BROKER_SETTINGS } from '../settings';
import type {
	BlobBrokerProviderContext,
	BlobBrokerSettings,
	ProviderFileUploader,
	UrlUploader,
} from '../types';

/** 临时目录清单 */
const dirs: string[] = [];

/** 测试图片 base64 */
const IMAGE_BASE64 = Buffer.from('hello broker').toString('base64');

/** 测试 data URL */
const IMAGE_DATA_URL = `data:image/png;base64,${IMAGE_BASE64}`;

/** 官方 OpenAI provider 上下文 */
const OPENAI_PROVIDER: BlobBrokerProviderContext = {
	apiProtocol: 'openai-responses',
	vendorId: 'openai',
	baseUrl: 'https://api.openai.com/v1',
	apiKey: 'sk-test',
};

/** 构造带一张用户图片的消息 */
function imageMessages(): ModelMessage[] {
	return [
		{
			role: 'user',
			content: [{ type: 'image', image: IMAGE_DATA_URL, mediaType: 'image/png' }],
		} as ModelMessage,
	];
}

/** 读取第一张图片字段 */
function imageOf(messages: ModelMessage[]): unknown {
	const content = messages[0].content as Array<Record<string, unknown>>;
	return content[0].image;
}

/** 构造测试存储 */
function makeStore(): BlobBrokerStore {
	const dir = mkdtempSync(join(tmpdir(), 'yuna-blob-broker-broker-'));
	dirs.push(dir);
	return new BlobBrokerStore({
		filePath: join(dir, 'index.json'),
		cacheCapacityBytes: 0,
		ttlMs: 0,
		now: () => 1000,
		persistDebounceMs: 0,
	});
}

/** 构造配置 */
function makeConfig(patch: Partial<BlobBrokerSettings>): BlobBrokerSettings {
	return {
		...DEFAULT_BLOB_BROKER_SETTINGS,
		enabled: true,
		...patch,
	};
}

/** 成功的 provider 文件上传器 */
function providerFilesOk(): ProviderFileUploader & { calls: number } {
	const uploader = {
		calls: 0,
		async upload(input: { bytes: Buffer }) {
			uploader.calls += 1;
			return {
				provider: 'openai' as const,
				fileId: 'file-abc',
				bytes: input.bytes.length,
			};
		},
	};
	return uploader;
}

/** 失败的 URL 上传器 */
function urlUploader(url: string | null, counter?: { calls: number }): UrlUploader {
	return {
		async upload(input) {
			if (counter) {
				counter.calls += 1;
			}
			return url ? { url, bytes: input.bytes.length } : null;
		},
	};
}

afterEach(() => {
	for (const dir of dirs.splice(0)) {
		rmSync(dir, { recursive: true, force: true });
	}
});

describe('BlobBroker.decorateMessages', () => {
	it('关闭时原样返回（同一数组）', async () => {
		const messages = imageMessages();
		const broker = new BlobBroker(makeConfig({ enabled: false }), {
			store: makeStore(),
		});
		await expect(broker.decorateMessages(messages, OPENAI_PROVIDER)).resolves.toBe(messages);
	});

	it('开启且 provider files 可用时改写为占位 URL', async () => {
		const uploader = providerFilesOk();
		const broker = new BlobBroker(
			makeConfig({ priority: ['provider-files'] }),
			{ store: makeStore(), providerFiles: uploader },
		);
		const rewritten = await broker.decorateMessages(imageMessages(), OPENAI_PROVIDER);
		expect(imageOf(rewritten)).toMatch(
			/^https:\/\/yuna-blob-file\.invalid\/openai\/file-abc$/,
		);
		expect(uploader.calls).toBe(1);
	});

	it('provider files 失败后按顺序回退自托管，匿名不再尝试', async () => {
		const selfCalls = { calls: 0 };
		const anonymousCalls = { calls: 0 };
		const providerFiles = { async upload() { return null; } };
		const selfHosted = urlUploader('https://cdn.example/a.png', selfCalls);
		const anonymous = urlUploader('https://0x0.st/a.png', anonymousCalls);
		const broker = new BlobBroker(
			makeConfig({
				priority: ['provider-files', 'self-hosted', 'anonymous'],
			}),
			{
				store: makeStore(),
				providerFiles,
				selfHosted,
				anonymous,
			},
		);
		const rewritten = await broker.decorateMessages(imageMessages(), OPENAI_PROVIDER);
		expect(imageOf(rewritten)).toBe('https://cdn.example/a.png');
		expect(selfCalls.calls).toBe(1);
		expect(anonymousCalls.calls).toBe(0);
	});

	it('全部上传器失败时回退 base64 且不抛错', async () => {
		const store = makeStore();
		const broker = new BlobBroker(
			makeConfig({
				priority: ['provider-files', 'self-hosted', 'anonymous'],
			}),
			{
				store,
				providerFiles: { async upload() { return null; } },
				selfHosted: urlUploader(null),
				anonymous: urlUploader(null),
			},
		);
		const messages = imageMessages();
		const rewritten = await broker.decorateMessages(messages, OPENAI_PROVIDER);
		expect(imageOf(rewritten)).toBe(IMAGE_DATA_URL);
		expect(store.stats().failures).toBeGreaterThan(0);
		expect(store.stats().failuresByReason['anonymous:upload-failed']).toBe(1);
	});

	it('自托管端点非法时记录原因并继续回退匿名上传器', async () => {
		const store = makeStore();
		const broker = new BlobBroker(
			makeConfig({
				priority: ['self-hosted', 'anonymous'],
				selfHosted: {
					endpoint: 'https://192.168.1.10/upload',
					token: '',
					fieldName: 'file',
				},
			}),
			{
				store,
				anonymous: urlUploader('https://0x0.st/a.png'),
			},
		);
		const rewritten = await broker.decorateMessages(imageMessages(), OPENAI_PROVIDER);
		expect(imageOf(rewritten)).toBe('https://0x0.st/a.png');
		expect(store.stats().failuresByReason['self-hosted:private-address']).toBe(1);
	});

	it('同一内容二次发送命中缓存并复用引用', async () => {
		const store = makeStore();
		const uploader = providerFilesOk();
		const broker = new BlobBroker(
			makeConfig({ priority: ['provider-files'] }),
			{ store, providerFiles: uploader },
		);
		const first = await broker.decorateMessages(imageMessages(), OPENAI_PROVIDER);
		const second = await broker.decorateMessages(imageMessages(), OPENAI_PROVIDER);
		expect(uploader.calls).toBe(1);
		expect(imageOf(second)).toBe(imageOf(first));
		expect(store.stats().hits).toBe(1);
	});

	it('provider 文件租约到期后重新上传而非复用失效 file id', async () => {
		let now = 1000;
		const dir = mkdtempSync(join(tmpdir(), 'yuna-blob-broker-lease-'));
		dirs.push(dir);
		const store = new BlobBrokerStore({
			filePath: join(dir, 'index.json'),
			cacheCapacityBytes: 0,
			ttlMs: 0,
			now: () => now,
			persistDebounceMs: 0,
		});
		let calls = 0;
		const uploader: ProviderFileUploader = {
			async upload(input) {
				calls += 1;
				return {
					provider: 'openai',
					fileId: `file-${calls}`,
					bytes: input.bytes.length,
					expiresAt: now + 100,
				};
			},
		};
		const broker = new BlobBroker(
			makeConfig({ priority: ['provider-files'] }),
			{ store, providerFiles: uploader, now: () => now },
		);
		const first = await broker.decorateMessages(imageMessages(), OPENAI_PROVIDER);
		expect(calls).toBe(1);
		// info 租约内复用同一 file id
		now = 1050;
		const cached = await broker.decorateMessages(imageMessages(), OPENAI_PROVIDER);
		expect(imageOf(cached)).toBe(imageOf(first));
		expect(calls).toBe(1);
		// info 远端租约到期后必须重新上传，不得复用已失效 file id
		now = 1200;
		const refreshed = await broker.decorateMessages(imageMessages(), OPENAI_PROVIDER);
		expect(calls).toBe(2);
		expect(imageOf(refreshed)).not.toBe(imageOf(first));
	});

	it('并发发送同一内容只上传一次（幂等）', async () => {
		const store = makeStore();
		let calls = 0;
		const uploader: ProviderFileUploader = {
			async upload(input) {
				calls += 1;
				await new Promise((resolve) => setTimeout(resolve, 10));
				return {
					provider: 'openai',
					fileId: 'file-abc',
					bytes: input.bytes.length,
				};
			},
		};
		const broker = new BlobBroker(
			makeConfig({ priority: ['provider-files'] }),
			{ store, providerFiles: uploader },
		);
		const [first, second] = await Promise.all([
			broker.decorateMessages(imageMessages(), OPENAI_PROVIDER),
			broker.decorateMessages(imageMessages(), OPENAI_PROVIDER),
		]);
		expect(calls).toBe(1);
		expect(imageOf(first)).toBe(imageOf(second));
		expect(store.stats().uploads).toBe(1);
	});

	it('未知厂商端点不改写（保守回退 base64）', async () => {
		const broker = new BlobBroker(makeConfig({ priority: ['anonymous'] }), {
			store: makeStore(),
			anonymous: urlUploader('https://0x0.st/a.png'),
		});
		const messages = imageMessages();
		const rewritten = await broker.decorateMessages(messages, {
			...OPENAI_PROVIDER,
			vendorId: 'unknown-proxy',
			baseUrl: 'https://proxy.example/v1',
		});
		expect(imageOf(rewritten)).toBe(IMAGE_DATA_URL);
	});
});
