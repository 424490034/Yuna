/**
 * blobBroker/upload-chain-run — 单张图片的有序上传器尝试。
 *
 * 职责：按设置优先级尝试 provider 原生文件 → 自托管 → 匿名图床；
 * 任一成功即返回引用与远端字节，全部失败记录原因并返回 null（调用方回退 inline）。
 */

import { aiLogger } from '../../../../logger';
import { makeProviderFileMarker } from '../../../core/providerFileReferenceCore';
import { resolveProviderFileProvider } from './provider-files';
import { referenceBytesOf, type BlobBrokerStore } from './store';
import type {
	BlobBrokerCacheEntry,
	BlobBrokerProviderContext,
	BlobBrokerReference,
	BlobBrokerSettings,
	CollectedImage,
	ProviderFileDeleteAction,
	ProviderFileUploader,
	UrlUploader,
} from './types';

/** 有序尝试入参 */
export interface UploaderRunInput {
	/** 待上传图片 */
	image: CollectedImage;
	/** 本轮模型上下文 */
	provider: BlobBrokerProviderContext;
	/** provider 文件作用域（仅 provider 文件可用时有值） */
	scope: string | undefined;
	/** 上传文件名 */
	filename: string;
	/** 取消信号 */
	signal?: AbortSignal;
	/** 归一化设置 */
	config: BlobBrokerSettings;
	/** 缓存与统计 */
	store: BlobBrokerStore;
	/** provider 原文件上传器 */
	providerFiles: ProviderFileUploader;
	/** 自托管上传器 */
	selfHosted: UrlUploader | null;
	/** 匿名上传器 */
	anonymous: UrlUploader;
}

/** 上传成功结果（供上层写入缓存） */
export interface UploaderRunResult {
	/** 外链引用 */
	reference: BlobBrokerReference;
	/** 远端对象字节数 */
	remoteBytes: number;
	/** 远端租约到期时刻（毫秒，可选） */
	expiresAt?: number;
	/** 远端删除动作（仅进程内保留，供缓存清理使用） */
	deleteAction?: ProviderFileDeleteAction;
}

/** 记录失败并输出可读日志 */
function recordFailure(
	input: UploaderRunInput,
	reason: string,
	message: string,
): void {
	input.store.recordFailure(reason);
	aiLogger.warn(`[blob-broker] ${message}: hash=${input.image.hash.slice(0, 8)}…`);
}

/**
 * 按优先级执行一次上传。
 * @param input 图片、provider、上传器与配置
 * @returns 成功引用；全部失败或中止返回 null
 */
export async function runUploaderChain(
	input: UploaderRunInput,
): Promise<UploaderRunResult | null> {
	const { image, provider, signal } = input;
	const providerFileProvider = resolveProviderFileProvider(provider);
	const canUseProviderFiles = Boolean(
		providerFileProvider && input.config.providerFiles[providerFileProvider],
	);
	const extension = input.filename.split('.').pop() ?? 'bin';
	let attempted = false;
	for (const uploaderId of input.config.priority) {
		if (signal?.aborted) {
			return null;
		}
		if (uploaderId === 'provider-files') {
			if (!providerFileProvider || !canUseProviderFiles) {
				continue;
			}
			attempted = true;
			const result = await input.providerFiles.upload({
				provider,
				bytes: image.bytes,
				mimeType: image.mimeType,
				filename: input.filename,
				...(signal ? { signal } : {}),
			});
			if (signal?.aborted) {
				return null;
			}
			if (result) {
				return {
					reference: {
						source: 'provider-file',
						provider: result.provider,
						fileId: result.fileId,
						markerUrl: makeProviderFileMarker(result.provider, result.fileId),
					},
					remoteBytes: result.bytes,
					...(result.expiresAt !== undefined
						? { expiresAt: result.expiresAt }
						: {}),
					...(result.delete !== undefined
						? { deleteAction: result.delete }
						: {}),
				};
			}
			recordFailure(
				input,
				'provider-files:upload-failed',
				'provider 文件上传失败，继续下一上传器',
			);
			continue;
		}
		if (uploaderId === 'self-hosted') {
			if (!input.selfHosted) {
				continue;
			}
			attempted = true;
			// info 端点非法时上传器为占位，仅记录原因并继续回退，不阻断后续上传器
			if (input.selfHosted.unavailableReason) {
				recordFailure(
					input,
					`self-hosted:${input.selfHosted.unavailableReason}`,
					`自托管端点不可用（${input.selfHosted.unavailableReason}），继续下一上传器`,
				);
				continue;
			}
			const result = await input.selfHosted.upload({
				bytes: image.bytes,
				mimeType: image.mimeType,
				filename: input.filename,
				extension,
				...(signal ? { signal } : {}),
			});
			if (signal?.aborted) {
				return null;
			}
			if (result) {
				return {
					reference: { source: 'self-hosted', url: result.url },
					remoteBytes: result.bytes,
				};
			}
			recordFailure(
				input,
				'self-hosted:upload-failed',
				'自托管上传失败，继续下一上传器',
			);
			continue;
		}
		attempted = true;
		const result = await input.anonymous.upload({
			bytes: image.bytes,
			mimeType: image.mimeType,
			filename: input.filename,
			extension,
			...(signal ? { signal } : {}),
		});
		if (signal?.aborted) {
			return null;
		}
		if (result) {
			return {
				reference: { source: 'anonymous', url: result.url },
				remoteBytes: result.bytes,
			};
		}
		recordFailure(input, 'anonymous:upload-failed', '匿名图床上传失败');
	}
	if (!attempted) {
		input.store.recordFailure('no-uploader-available');
	}
	aiLogger.warn(
		`[blob-broker] 图片外链全部失败，回退 base64: hash=${image.hash.slice(0, 8)}…`,
	);
	return null;
}

/** 由上传结果构造缓存条目 */
export function cacheEntryFromRun(
	image: CollectedImage,
	result: UploaderRunResult,
	scope: string | undefined,
	now: number,
): BlobBrokerCacheEntry {
	return {
		hash: image.hash,
		mimeType: image.mimeType,
		reference: result.reference,
		inlineBytes: image.inlineBytes,
		referenceBytes: referenceBytesOf(result.reference),
		remoteBytes: result.remoteBytes,
		...(scope ? { providerScope: scope } : {}),
		...(result.expiresAt !== undefined ? { expiresAt: result.expiresAt } : {}),
		createdAt: now,
		lastUsedAt: now,
	};
}
