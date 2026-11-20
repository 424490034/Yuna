/**
 * blobBroker/upload-chain — 单张图片的缓存命中与并发去重。
 *
 * 职责：先查内容寻址缓存，未命中时按设置优先级委派有序上传；
 * 同一内容/作用域的进行中上传跨轮复用，成功即写入缓存与统计，
 * 全部失败仅记录原因并返回 null（调用方保留 base64）。
 */

import { resolveProviderFileProvider } from './provider-files';
import { filenameForHash, hashImageBytes } from './media';
import type { BlobBrokerStore } from './store';
import { cacheEntryFromRun, runUploaderChain } from './upload-chain-run';
import type {
	BlobBrokerProviderContext,
	BlobBrokerProviderFileProvider,
	BlobBrokerReference,
	BlobBrokerSettings,
	CollectedImage,
	ProviderFileDeleteAction,
	ProviderFileUploader,
	UrlUploader,
} from './types';

/** provider 文件清理报告 */
export interface ProviderFileCleanupReport {
	/** 尝试删除数 */
	attempted: number;
	/** 删除成功数 */
	deleted: number;
	/** 删除失败数（保留失败不阻断清理） */
	failed: number;
}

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
	/** provider 文件远端删除动作（仅内存保留，不写入索引） */
	private readonly providerDeletes = new Map<string, ProviderFileDeleteAction>();

	constructor(options: UploadChainOptions) {
		this.config = options.config;
		this.store = options.store;
		this.providerFiles = options.providerFiles;
		this.selfHosted = options.selfHosted;
		this.anonymous = options.anonymous;
		this.now = options.now;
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
		const task = this.upload(image, provider, scope, signal).finally(cleanup);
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
		signal?: AbortSignal,
	): Promise<BlobBrokerReference | null> {
		const result = await runUploaderChain({
			image,
			provider,
			scope,
			filename: filenameForHash(image.hash, image.mimeType),
			...(signal ? { signal } : {}),
			config: this.config,
			store: this.store,
			providerFiles: this.providerFiles,
			selfHosted: this.selfHosted,
			anonymous: this.anonymous,
		});
		if (!result) {
			return null;
		}
		if (result.deleteAction) {
			this.providerDeletes.set(
				`${image.hash}|${scope ?? ''}`,
				result.deleteAction,
			);
		}
		this.store.record(cacheEntryFromRun(image, result, scope, this.now()));
		return result.reference;
	}

	/**
	 * 执行已登记 provider 文件的远端删除（缓存清空前调用；失败不阻断）。
	 * @param signal 会话/请求级取消信号
	 * @returns 清理计数
	 */
	async releaseProviderFiles(
		signal?: AbortSignal,
	): Promise<ProviderFileCleanupReport> {
		const actions = [...this.providerDeletes.values()];
		this.providerDeletes.clear();
		let deleted = 0;
		let failed = 0;
		for (const action of actions) {
			if (!this.providerFiles.delete) {
				failed += 1;
				continue;
			}
			const ok = await this.providerFiles.delete(action, signal);
			if (ok) {
				deleted += 1;
			} else {
				failed += 1;
			}
		}
		return { attempted: actions.length, deleted, failed };
	}
}
