/**
 * blobBroker/broker — 图像外链托管的编排层。
 *
 * 职责：按「内容哈希 → 缓存 → 有序上传器链 → base64 回退」执行改写；
 * 单张图片失败只降级为内联，绝不让整轮发送失败；统计与失败原因写入 store。
 */

import type { ModelMessage } from 'ai';
import { aiLogger } from '../../../../logger';
import { createAnonymousUploader } from './uploaders-anonymous';
import { createSelfHostedUploader } from './uploaders-self-hosted';
import { createProviderFileUploader } from './provider-files';
import { applyMessageImageReferences, collectMessageImages } from './references';
import { mapLimit } from './concurrency';
import { supportsRemoteImageUrls } from './provider-url-support';
import { UploadChain } from './upload-chain';
import type {
	BlobBrokerDeps,
	BlobBrokerProviderContext,
	BlobBrokerReference,
	BlobBrokerSettings,
	CollectedImage,
	ProviderFileUploader,
	UrlUploader,
} from './types';

/** 缺省并发上传上限 */
const DEFAULT_MAX_CONCURRENT = 3;

/** 图像外链编排器 */
export class BlobBroker {
	private readonly config: BlobBrokerSettings;
	private readonly deps: BlobBrokerDeps;
	private readonly chain: UploadChain;
	private readonly maxConcurrent: number;

	constructor(config: BlobBrokerSettings, deps: BlobBrokerDeps) {
		this.config = config;
		this.deps = deps;
		const fetchImpl = deps.fetchImpl;
		const providerFiles: ProviderFileUploader =
			deps.providerFiles ??
			createProviderFileUploader({
				...(fetchImpl ? { fetchImpl } : {}),
				...(deps.timeoutMs ? { timeoutMs: deps.timeoutMs } : {}),
			});
		const selfHosted: UrlUploader | null =
			deps.selfHosted ??
			createSelfHostedUploader(config.selfHosted, {
				...(fetchImpl ? { fetchImpl } : {}),
				...(deps.timeoutMs ? { timeoutMs: deps.timeoutMs } : {}),
			});
		const anonymous: UrlUploader =
			deps.anonymous ??
			createAnonymousUploader({
				...(fetchImpl ? { fetchImpl } : {}),
				...(deps.timeoutMs ? { timeoutMs: deps.timeoutMs } : {}),
			});
		this.chain = new UploadChain({
			config,
			store: deps.store,
			providerFiles,
			selfHosted,
			anonymous,
			now: deps.now ?? Date.now,
		});
		this.maxConcurrent = Math.max(1, deps.maxConcurrent ?? DEFAULT_MAX_CONCURRENT);
	}

	/**
	 * 改写消息序列中的图片为外链引用（关闭/不支持时原样返回）。
	 * @param messages 发往 provider 的消息序列
	 * @param provider 本轮模型上下文
	 * @returns 改写后的消息序列
	 */
	async decorateMessages(
		messages: readonly ModelMessage[],
		provider: BlobBrokerProviderContext,
	): Promise<ModelMessage[]> {
		if (!this.config.enabled || !supportsRemoteImageUrls(provider)) {
			return messages as ModelMessage[];
		}
		const images = collectMessageImages(messages);
		if (images.length === 0) {
			return messages as ModelMessage[];
		}
		const grouped = new Map<string, CollectedImage>();
		for (const image of images) {
			if (!grouped.has(image.hash)) {
				grouped.set(image.hash, image);
			}
		}
		const refByHash = new Map<string, BlobBrokerReference>();
		const resolved = await mapLimit(
			[...grouped.values()],
			this.maxConcurrent,
			(image) =>
				this.chain.resolve(image, provider).catch(() => {
					this.deps.store.recordFailure('broker:exception');
					aiLogger.warn(
						`[blob-broker] 外链解析异常，回退 base64: hash=${image.hash.slice(0, 8)}…`,
					);
					return null;
				}),
		);
		[...grouped.values()].forEach((image, index) => {
			const reference = resolved[index];
			if (reference) {
				refByHash.set(image.hash, reference);
			}
		});
		return applyMessageImageReferences(messages, refByHash);
	}
}
