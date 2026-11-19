/**
 * upload-chain 测试 — 响应体读取停滞超时后释放 pending，允许后续重试。
 */

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_BLOB_BROKER_SETTINGS } from '../settings';
import { BlobBrokerStore } from '../store';
import { UploadChain } from '../upload-chain';
import { createAnonymousUploader } from '../uploaders-anonymous';
import type {
	BlobBrokerProviderContext,
	BlobBrokerSettings,
	CollectedImage,
	ProviderFileUploader,
} from '../types';

/** 临时目录清单 */
const dirs: string[] = [];

/** 官方 OpenAI provider 上下文 */
const PROVIDER: BlobBrokerProviderContext = {
	apiProtocol: 'openai-responses',
	vendorId: 'openai',
	baseUrl: 'https://api.openai.com/v1',
	apiKey: 'sk-test',
};

/** 待上传图片（内容固定，便于验证 pending 去重键一致） */
const IMAGE: CollectedImage = {
	hash: 'hung-body-image',
	bytes: Buffer.from('hung body image'),
	mimeType: 'image/png',
	inlineBytes: 16,
};

/** 构造测试存储 */
function makeStore(): BlobBrokerStore {
	const dir = mkdtempSync(join(tmpdir(), 'yuna-blob-broker-chain-'));
	dirs.push(dir);
	return new BlobBrokerStore({
		filePath: join(dir, 'index.json'),
		cacheCapacityBytes: 0,
		ttlMs: 0,
		now: () => 1000,
		persistDebounceMs: 0,
	});
}

/** 构造仅走匿名上传的配置 */
function makeConfig(): BlobBrokerSettings {
	return { ...DEFAULT_BLOB_BROKER_SETTINGS, enabled: true, priority: ['anonymous'] };
}

afterEach(() => {
	for (const dir of dirs.splice(0)) {
		rmSync(dir, { recursive: true, force: true });
	}
	jest.useRealTimers();
});

describe('UploadChain provider 文件清理', () => {
	it('releaseProviderFiles 执行远端删除并返回计数', async () => {
		const store = makeStore();
		const deleted: string[] = [];
		const providerFiles: ProviderFileUploader = {
			async upload(input) {
				return {
					provider: 'openai',
					fileId: 'file-clean',
					bytes: input.bytes.length,
					expiresAt: 2000,
					delete: {
						url: 'https://api.openai.com/v1/files/file-clean',
						method: 'DELETE',
						headers: { Authorization: 'Bearer sk-test' },
					},
				};
			},
			async delete(action) {
				deleted.push(action.url);
				return true;
			},
		};
		const chain = new UploadChain({
			config: { ...makeConfig(), priority: ['provider-files'] },
			store,
			providerFiles,
			selfHosted: null,
			anonymous: createAnonymousUploader({ endpoint: 'https://anon.example' }),
			now: () => 1000,
		});
		const reference = await chain.resolve(IMAGE, PROVIDER);
		expect(reference?.source).toBe('provider-file');
		const report = await chain.releaseProviderFiles();
		expect(report).toEqual({ attempted: 1, deleted: 1, failed: 0 });
		expect(deleted).toEqual(['https://api.openai.com/v1/files/file-clean']);
		// info 远端清理后本地缓存仍由调用方统一清空（此处验证缓存仍在，避免误删）
		expect(store.stats().entries).toBe(1);
	});
});

describe('UploadChain pending', () => {
	it('响应体读取超时后清理 pending，后续同内容可重新上传', async () => {
		jest.useFakeTimers();
		/** 响应体读取开始等待器队列 */
		const bodyStartWaiters: Array<() => void> = [];
		/** 等待下一次响应体开始读取 */
		const waitBodyStart = (): Promise<void> =>
			new Promise<void>((resolve) => {
				bodyStartWaiters.push(resolve);
			});
		/** 实际发出的上传请求次数 */
		let fetchCalls = 0;
		const fetchImpl = jest.fn(async () => {
			fetchCalls += 1;
			return {
				ok: true,
				status: 200,
				body: { cancel: async () => undefined },
				text: () => {
					bodyStartWaiters.shift()?.();
					return new Promise<string>(() => undefined);
				},
			};
		}) as unknown as typeof globalThis.fetch;
		const providerFiles: ProviderFileUploader = { async upload() { return null; } };
		const chain = new UploadChain({
			config: makeConfig(),
			store: makeStore(),
			providerFiles,
			selfHosted: null,
			anonymous: createAnonymousUploader({
				endpoint: 'https://anon.example',
				fetchImpl,
				lookupFn: async () => [{ address: '93.184.216.34' }],
				timeoutMs: 1000,
			}),
			now: () => 1000,
		});

		const firstBody = waitBodyStart();
		const first = chain.resolve(IMAGE, PROVIDER);
		await firstBody;
		await jest.advanceTimersByTimeAsync(1000);
		await expect(first).resolves.toBeNull();
		expect(fetchCalls).toBe(1);

		// info pending 已清理：相同内容再次解析会重新发起上传而非复用挂起任务
		const secondBody = waitBodyStart();
		const second = chain.resolve(IMAGE, PROVIDER);
		await secondBody;
		await jest.advanceTimersByTimeAsync(1000);
		await expect(second).resolves.toBeNull();
		expect(fetchCalls).toBe(2);
	});
});
