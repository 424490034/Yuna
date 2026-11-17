/**
 * blobBroker/storeStats — 缓存统计的计数累加与快照复制。
 *
 * 职责：把「命中/上传/失败」的统计改写收口为纯函数，
 * 供 store 生命周期复用；不触碰条目表与磁盘。
 */

import { emptySourceStats } from './storeSnapshot';
import type {
	BlobBrokerCacheEntry,
	BlobBrokerSourceStats,
	BlobBrokerStatsSnapshot,
} from './types';

/** 获取或创建来源统计桶 */
export function sourceStatsFor(
	stats: BlobBrokerStatsSnapshot,
	source: string,
): BlobBrokerSourceStats {
	const existing = stats.bySource[source];
	if (existing) {
		return existing;
	}
	const created = emptySourceStats();
	stats.bySource[source] = created;
	return created;
}

/** 记录一次缓存命中（含来源桶与节省字节） */
export function applyHit(
	stats: BlobBrokerStatsSnapshot,
	entry: BlobBrokerCacheEntry,
	now: number,
): void {
	const referenceBytes = entry.referenceBytes;
	stats.hits += 1;
	stats.inlineBytes += entry.inlineBytes;
	stats.referenceBytes += referenceBytes;
	stats.savedBytes += entry.inlineBytes - referenceBytes;
	const source = sourceStatsFor(stats, entry.reference.source);
	source.hits += 1;
	source.inlineBytes += entry.inlineBytes;
	source.referenceBytes += referenceBytes;
	source.savedBytes += entry.inlineBytes - referenceBytes;
	stats.updatedAt = now;
}

/** 记录一次上传成功（含来源桶与远端字节） */
export function applyUpload(
	stats: BlobBrokerStatsSnapshot,
	entry: BlobBrokerCacheEntry,
	now: number,
): void {
	const referenceBytes = entry.referenceBytes;
	stats.uploads += 1;
	stats.inlineBytes += entry.inlineBytes;
	stats.referenceBytes += referenceBytes;
	stats.remoteBytes += entry.remoteBytes;
	stats.savedBytes += entry.inlineBytes - referenceBytes;
	const source = sourceStatsFor(stats, entry.reference.source);
	source.uploads += 1;
	source.inlineBytes += entry.inlineBytes;
	source.referenceBytes += referenceBytes;
	source.savedBytes += entry.inlineBytes - referenceBytes;
	stats.updatedAt = now;
}

/** 记录一次上传失败（按原因计数） */
export function applyFailure(
	stats: BlobBrokerStatsSnapshot,
	reason: string,
	now: number,
): void {
	stats.failures += 1;
	stats.failuresByReason[reason] = (stats.failuresByReason[reason] ?? 0) + 1;
	stats.updatedAt = now;
}

/** 复制统计快照（条目数与嵌套对象均取实时值） */
export function cloneStats(
	stats: BlobBrokerStatsSnapshot,
	entries: number,
): BlobBrokerStatsSnapshot {
	return {
		...stats,
		entries,
		failuresByReason: { ...stats.failuresByReason },
		bySource: Object.fromEntries(
			Object.entries(stats.bySource).map(([source, value]) => [
				source,
				{ ...value },
			]),
		),
	};
}
