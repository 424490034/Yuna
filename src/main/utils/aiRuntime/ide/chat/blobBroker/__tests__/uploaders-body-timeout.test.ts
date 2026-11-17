/**
 * blobBroker/uploaders 响应体读取测试 — 超时/中止必须取消响应体并返回 null。
 */

import { createSelfHostedUploader } from '../uploaders-self-hosted';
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

/** 构造响应头已返回但响应体永不结束的上传 fetch */
function hungBodyFetch(cancel: jest.Mock): {
	fetchImpl: typeof globalThis.fetch;
	bodyStarted: Promise<void>;
} {
	/** 响应体读取开始通知 */
	let notifyBodyStarted: () => void = () => undefined;
	const bodyStarted = new Promise<void>((resolve) => {
		notifyBodyStarted = resolve;
	});
	const fetchImpl = jest.fn(async () => ({
		ok: true,
		status: 200,
		body: { cancel },
		text: () => {
			notifyBodyStarted();
			return new Promise<string>(() => undefined);
		},
	})) as unknown as typeof globalThis.fetch;
	return { fetchImpl, bodyStarted };
}

afterEach(() => {
	jest.useRealTimers();
});

describe('blobBroker uploaders 响应体读取', () => {
	it('响应体读取停滞时超时取消响应体并返回 null', async () => {
		jest.useFakeTimers();
		/** 响应体取消次数 */
		const cancel = jest.fn(async () => undefined);
		const { fetchImpl, bodyStarted } = hungBodyFetch(cancel);
		const uploader = createAnonymousUploader({
			endpoint: 'https://anon.example',
			fetchImpl,
			lookupFn: PUBLIC_LOOKUP,
			timeoutMs: 1000,
		});
		const pending = uploader.upload(INPUT);
		await bodyStarted;
		await jest.advanceTimersByTimeAsync(1000);
		await expect(pending).resolves.toBeNull();
		expect(cancel).toHaveBeenCalled();
	});

	it('响应体读取期间外部中止时取消响应体并返回 null', async () => {
		/** 响应体取消次数 */
		const cancel = jest.fn(async () => undefined);
		const { fetchImpl, bodyStarted } = hungBodyFetch(cancel);
		const uploader = createSelfHostedUploader(
			{ endpoint: 'https://upload.example/api', token: '', fieldName: 'file' },
			{ fetchImpl, lookupFn: PUBLIC_LOOKUP, timeoutMs: 60_000 },
		);
		const controller = new AbortController();
		const pending = uploader?.upload({ ...INPUT, signal: controller.signal });
		await bodyStarted;
		controller.abort();
		await expect(pending).resolves.toBeNull();
		expect(cancel).toHaveBeenCalled();
	});
});
