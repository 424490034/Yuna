/**
 * blobBroker/abort 测试 — 取消信号透传、中止不写缓存且不误计失败。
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
	ProviderFileUploader,
} from '../types';

/** 临时目录清单 */
const dirs: string[] = [];

/** 测试图片 data URL */
const IMAGE_DATA_URL = `data:image/png;base64,${Buffer.from('abort image').toString('base64')}`;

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
	const dir = mkdtempSync(join(tmpdir(), 'yuna-blob-broker-abort-'));
	dirs.push(dir);
	return new BlobBrokerStore({
		filePath: join(dir, 'index.json'),
		cacheCapacityBytes: 0,
		ttlMs: 0,
		now: () => 1000,
		persistDebounceMs: 0,
	});
}

afterEach(() => {
	for (const dir of dirs.splice(0)) {
		rmSync(dir, { recursive: true, force: true });
	}
});

describe('BlobBroker abort signal', () => {
	it('中止后清空 pending，后续同内容可再次上传且不误计失败', async () => {
		let calls = 0;
		const uploader: ProviderFileUploader = {
			async upload(input) {
				calls += 1;
				if (!input.signal) {
					return {
						provider: 'openai',
						fileId: 'file-after-abort',
						bytes: input.bytes.length,
					};
				}
				if (input.signal.aborted) {
					return null;
				}
				await new Promise<void>((resolve) => {
					input.signal?.addEventListener('abort', () => resolve(), { once: true });
				});
				return null;
			},
		};
		const store = makeStore();
		const broker = new BlobBroker(
			{
				...DEFAULT_BLOB_BROKER_SETTINGS,
				enabled: true,
				priority: ['provider-files'],
			},
			{ store, providerFiles: uploader },
		);
		const controller = new AbortController();
		const first = broker.decorateMessages(imageMessages(), OPENAI_PROVIDER, {
			signal: controller.signal,
		});
		await new Promise((resolve) => setTimeout(resolve, 0));
		controller.abort();
		const firstResult = await first;
		expect(imageOf(firstResult)).toBe(IMAGE_DATA_URL);
		expect(calls).toBe(1);
		expect(store.stats().failures).toBe(0);
		expect(store.stats().uploads).toBe(0);

		const second = await broker.decorateMessages(
			imageMessages(),
			OPENAI_PROVIDER,
		);
		expect(calls).toBe(2);
		expect(imageOf(second)).toMatch(
			/^https:\/\/yuna-blob-file\.invalid\/openai\/file-after-abort$/,
		);
		expect(store.stats().uploads).toBe(1);
	});
});
