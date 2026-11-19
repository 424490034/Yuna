/**
 * blobBroker/storeSnapshot — 缓存索引与统计快照的持久化形状解析。
 *
 * 职责：校验磁盘 JSON 的条目/统计字段，非法字段回落缺省；
 * 与 store.ts 的读写生命周期分离，避免单文件过长。
 */

import type {
	BlobBrokerCacheEntry,
	BlobBrokerReference,
	BlobBrokerSourceStats,
	BlobBrokerStatsSnapshot,
} from './types';

/** 持久化文件版本 */
export const PERSIST_VERSION = 2;

/** 持久化索引形状 */
export interface PersistedIndex {
	version: number;
	entries: BlobBrokerCacheEntry[];
	stats: BlobBrokerStatsSnapshot;
}

/** 判断普通对象 */
export function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 判断非负有限整数 */
function isNonNegativeInt(value: unknown): value is number {
	return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

/** 空来源统计 */
export function emptySourceStats(): BlobBrokerSourceStats {
	return { uploads: 0, hits: 0, inlineBytes: 0, referenceBytes: 0, savedBytes: 0 };
}

/** 空统计快照 */
export function emptyStats(now: number): BlobBrokerStatsSnapshot {
	return {
		entries: 0,
		hits: 0,
		uploads: 0,
		failures: 0,
		inlineBytes: 0,
		referenceBytes: 0,
		remoteBytes: 0,
		savedBytes: 0,
		failuresByReason: {},
		bySource: {},
		updatedAt: now,
	};
}

/** 校验缓存条目形状 */
export function parseEntry(value: unknown): BlobBrokerCacheEntry | null {
	if (!isRecord(value) || !isRecord(value.reference)) {
		return null;
	}
	const reference = value.reference as unknown as BlobBrokerReference;
	if (
		typeof value.hash !== 'string' ||
		typeof value.mimeType !== 'string' ||
		(reference.source !== 'provider-file' &&
			reference.source !== 'self-hosted' &&
			reference.source !== 'anonymous') ||
		!isNonNegativeInt(value.inlineBytes) ||
		!isNonNegativeInt(value.referenceBytes) ||
		!isNonNegativeInt(value.remoteBytes) ||
		!isNonNegativeInt(value.createdAt) ||
		!isNonNegativeInt(value.lastUsedAt)
	) {
		return null;
	}
	return {
		hash: value.hash,
		mimeType: value.mimeType,
		reference,
		inlineBytes: value.inlineBytes,
		referenceBytes: value.referenceBytes,
		remoteBytes: value.remoteBytes,
		...(typeof value.providerScope === 'string'
			? { providerScope: value.providerScope }
			: {}),
		...(isNonNegativeInt(value.expiresAt)
			? { expiresAt: value.expiresAt }
			: {}),
		createdAt: value.createdAt,
		lastUsedAt: value.lastUsedAt,
	};
}

/** 校验统计快照并补齐缺省字段 */
export function parseStats(value: unknown, now: number): BlobBrokerStatsSnapshot {
	const fallback = emptyStats(now);
	if (!isRecord(value)) {
		return fallback;
	}
	const stats = { ...fallback };
	for (const key of [
		'entries',
		'hits',
		'uploads',
		'failures',
		'inlineBytes',
		'referenceBytes',
		'remoteBytes',
	] as const) {
		if (isNonNegativeInt(value[key])) {
			stats[key] = value[key];
		}
	}
	stats.savedBytes =
		typeof value.savedBytes === 'number' && Number.isSafeInteger(value.savedBytes)
			? value.savedBytes
			: 0;
	stats.updatedAt = isNonNegativeInt(value.updatedAt) ? value.updatedAt : now;
	if (isRecord(value.failuresByReason)) {
		for (const [reason, count] of Object.entries(value.failuresByReason)) {
			if (isNonNegativeInt(count)) {
				stats.failuresByReason[reason] = count;
			}
		}
	}
	if (isRecord(value.bySource)) {
		for (const [source, raw] of Object.entries(value.bySource)) {
			if (!isRecord(raw)) {
				continue;
			}
			const item = emptySourceStats();
			for (const key of Object.keys(item) as Array<keyof BlobBrokerSourceStats>) {
				if (isNonNegativeInt(raw[key])) {
					item[key] = raw[key];
				}
			}
			stats.bySource[source] = item;
		}
	}
	return stats;
}
