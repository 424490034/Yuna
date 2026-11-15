/**
 * blobBroker/upload-chain — 单张图片的有序上传链与缓存写入。
 *
 * 职责：先查内容寻址缓存，未命中时按设置优先级尝试
 * provider 原生文件 → 自托管 → 匿名图床；每次成功即写入缓存与统计，
 * 全部失败仅记录原因并返回 null（调用方保留 base64）。
 */

import { aiLogger } from '../../../../logger';
import { makeProviderFileMarker } from '../../../core/providerFileReferenceCore';
import { resolveProviderFileProvider } from './provider-files';
import { filenameForHash, hashImageBytes } from './media';
import { referenceBytesOf, type BlobBrokerStore } from './store';
import type {
	BlobBrokerProviderContext,
	BlobBrokerProviderFileProvider,
	BlobBrokerReference,
	BlobBrokerSettings,
	CollectedImage,
	ProviderFileUploader,
	UrlUploader,
} from './types';

/** 上传链构造入参 */
export interface UploadChainOptions {
	/** 归一化设置 */
	config: BlobBrokerSettings;
	/** 缓存与统计 */
	store: BlobBrokerStore;
	/** provider 原文件上传器 */
	providerFiles: ProviderFileUploader;
	/** 自托管上传器（未配置为 null） */
	selfHosted: UrlUploader | null;
	/** 匿名上传器 */
	anonymous: UrlUploader;
	/** 时钟 */
	now: () => number;
}

/** 计算 provider 文件作用域（账号 + 端点隔离，避免复用他人 file id） */
function providerScopeOf(
	provider: BlobBrokerProviderContext,
	fileProvider: BlobBrokerProviderFileProvider,
): string {
	const credential = provider.oauthAccessToken?.trim() || provider.apiKey;
	const credentialHash = hashImageBytes(Buffer.from(credential, 'utf8')).slice(0, 16);
	return `${fileProvider}:${credentialHash}:${provider.baseUrl}`;
}

/** 单张图片的上传链 */
export class UploadChain {
	private readonly config: BlobBrokerSettings;
	private readonly store: BlobBrokerStore;
	private readonly providerFiles: ProviderFileUploader;
	private readonly selfHosted: UrlUploader | null;
	private readonly anonymous: UrlUploader;
	private readonly now: () => number;
	/** 同一内容/作用域的进行中上传（跨轮并发去重，保证幂等） */
	private readonly pending = new Map<string, Promise<BlobBrokerReference | null>>();

	constructor(options: UploadChainOptions) {
		this.config = options.config;
		this.store = options.store;
		this.providerFiles = options.providerFiles;
		this.selfHosted = options.selfHosted;
		this.anonymous = options.anonymous;
		this.now = options.now;
	}

	/** 记录一次成功上传并返回引用 */
	private commit(
		image: CollectedImage,
		reference: BlobBrokerReference,
		remoteBytes: number,
		scope: string | undefined,
	): BlobBrokerReference {
		this.store.record({
			hash: image.hash,
			mimeType: image.mimeType,
			reference,
			inlineBytes: image.inlineBytes,
			referenceBytes: referenceBytesOf(reference),
			remoteBytes,
			...(scope ? { providerScope: scope } : {}),
			createdAt: this.now(),
			lastUsedAt: this.now(),
		});
		return reference;
	}

	/**
	 * 解析单张图片的外链引用。
	 * @param image 收集到的图片
	 * @param provider 模型上下文
	 * @param signal 会话/请求级取消信号
	 * @returns 引用；全部失败或已中止返回 null
	 */
	async resolve(
		image: CollectedImage,
		provider: BlobBrokerProviderContext,
		signal?: AbortSignal,
	): Promise<BlobBrokerReference | null> {
		if (signal?.aborted) {
			return null;
		}
		const providerFileProvider = resolveProviderFileProvider(provider);
		const canUseProviderFiles = Boolean(
			providerFileProvider && this.config.providerFiles[providerFileProvider],
		);
		const scope =
			canUseProviderFiles && providerFileProvider
				? providerScopeOf(provider, providerFileProvider)
				: undefined;
		const cached = this.store.lookup(image.hash, scope);
		// info provider 文件缓存仅在当前链路可用时复用，避免复用到已关闭/其他账号的 file id
		if (cached && (cached.reference.source !== 'provider-file' || canUseProviderFiles)) {
			return cached.reference;
		}

		const pendingKey = `${image.hash}|${scope ?? ''}`;
		const pending = this.pending.get(pendingKey);
		if (pending) {
			return pending;
		}
		const cleanup = (): void => {
			if (this.pending.get(pendingKey) === task) {
				this.pending.delete(pendingKey);
			}
		};
		const task = this.upload(
			image,
			provider,
			scope,
			filenameForHash(image.hash, image.mimeType),
			signal,
		).finally(cleanup);
		this.pending.set(pendingKey, task);
		// info 中止时立即移除去重项，后续请求可重新发起上传（底层 fetch 同步中止）
		if (signal) {
			const onAbort = (): void => cleanup();
			if (signal.aborted) {
				onAbort();
			} else {
				signal.addEventListener('abort', onAbort, { once: true });
			}
			void task.then(
				() => signal.removeEventListener('abort', onAbort),
				() => signal.removeEventListener('abort', onAbort),
			);
		}
		return task;
	}

	/** 执行有序上传链（未命中缓存时调用） */
	private async upload(
		image: CollectedImage,
		provider: BlobBrokerProviderContext,
		scope: string | undefined,
		filename: string,
		signal?: AbortSignal,
	): Promise<BlobBrokerReference | null> {
		const providerFileProvider = resolveProviderFileProvider(provider);
		const canUseProviderFiles = Boolean(
			providerFileProvider && this.config.providerFiles[providerFileProvider],
		);
		const extension = filename.split('.').pop() ?? 'bin';
		let attempted = false;
		for (const uploaderId of this.config.priority) {
			if (signal?.aborted) {
				return null;
			}
			if (uploaderId === 'provider-files') {
				if (!providerFileProvider || !canUseProviderFiles) {
					continue;
				}
				attempted = true;
				const result = await this.providerFiles.upload({
					provider,
					bytes: image.bytes,
					mimeType: image.mimeType,
					filename,
					...(signal ? { signal } : {}),
				});
				if (signal?.aborted) {
					return null;
				}
				if (result) {
					return this.commit(
						image,
						{
							source: 'provider-file',
							provider: result.provider,
							fileId: result.fileId,
							markerUrl: makeProviderFileMarker(result.provider, result.fileId),
						},
						result.bytes,
						scope,
					);
				}
				this.store.recordFailure('provider-files:upload-failed');
				aiLogger.warn(
					`[blob-broker] provider 文件上传失败，继续下一上传器: hash=${image.hash.slice(0, 8)}…`,
				);
				continue;
			}
			if (uploaderId === 'self-hosted') {
				if (!this.selfHosted) {
					continue;
				}
				attempted = true;
				// info 端点非法时上传器为占位，仅记录原因并继续回退，不阻断后续上传器
				if (this.selfHosted.unavailableReason) {
					this.store.recordFailure(
						`self-hosted:${this.selfHosted.unavailableReason}`,
					);
					aiLogger.warn(
						`[blob-broker] 自托管端点不可用（${this.selfHosted.unavailableReason}），继续下一上传器`,
					);
					continue;
				}
				const result = await this.selfHosted.upload({
					bytes: image.bytes,
					mimeType: image.mimeType,
					filename,
					extension,
					...(signal ? { signal } : {}),
				});
				if (signal?.aborted) {
					return null;
				}
				if (result) {
					return this.commit(
						image,
						{ source: 'self-hosted', url: result.url },
						result.bytes,
						scope,
					);
				}
				this.store.recordFailure('self-hosted:upload-failed');
				aiLogger.warn(
					`[blob-broker] 自托管上传失败，继续下一上传器: hash=${image.hash.slice(0, 8)}…`,
				);
				continue;
			}
			attempted = true;
			const result = await this.anonymous.upload({
				bytes: image.bytes,
				mimeType: image.mimeType,
				filename,
				extension,
				...(signal ? { signal } : {}),
			});
			if (signal?.aborted) {
				return null;
			}
			if (result) {
				return this.commit(
					image,
					{ source: 'anonymous', url: result.url },
					result.bytes,
					scope,
				);
			}
			this.store.recordFailure('anonymous:upload-failed');
			aiLogger.warn(
				`[blob-broker] 匿名图床上传失败: hash=${image.hash.slice(0, 8)}…`,
			);
		}
		if (!attempted) {
			this.store.recordFailure('no-uploader-available');
		}
		aiLogger.warn(
			`[blob-broker] 图片外链全部失败，回退 base64: hash=${image.hash.slice(0, 8)}…`,
		);
		return null;
	}
}
