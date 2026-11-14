/**
 * blobBroker/store — 内容寻址外链缓存与统计持久化。
 *
 * 职责：
 * - 以 sha256 为键缓存「内容 → 外链引用」，命中即复用，避免重复上传；
 * - TTL 按最近一次命中续期，容量上限按原始 base64 字节累计并按 LRU 淘汰；
 * - 统计与缓存合并写入单个 JSON 索引，临时文件 + 原子改名，写入失败静默重试。
 */

import { readFileSync } from 'node:fs';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type {
	BlobBrokerCacheEntry,
	BlobBrokerReference,
	BlobBrokerSourceStats,
	BlobBrokerStatsSnapshot,
} from './types';
import { referenceTextForStats } from './media';
import {
	PERSIST_VERSION,
	type PersistedIndex,
	emptySourceStats,
	emptyStats,
	isRecord,
	parseEntry,
	parseStats,
} from './storeSnapshot';

/** 存储构造入参 */
export interface BlobBrokerStoreOptions {
	/** 索引文件绝对路径（同目录原子改名） */
	filePath: string;
	/** 容量上限（原始 base64 字节累计；0 表示不限制） */
	cacheCapacityBytes: number;
	/** TTL 毫秒（0 表示不过期） */
	ttlMs: number;
	/** 时钟注入 */
	now?: () => number;
	/** 写入合并延迟（毫秒） */
	persistDebounceMs?: number;
}

/** 内容寻址外链缓存与统计存储 */
export class BlobBrokerStore {
	private readonly filePath: string;
	private readonly capacityBytes: number;
	private readonly ttlMs: number;
	private readonly now: () => number;
	private readonly persistDebounceMs: number;
	private readonly entries = new Map<string, BlobBrokerCacheEntry>();
	private statsValue: BlobBrokerStatsSnapshot;
	private persistTimer: ReturnType<typeof setTimeout> | null = null;
	private writeChain: Promise<void> = Promise.resolve();

	constructor(options: BlobBrokerStoreOptions) {
		this.filePath = options.filePath;
		this.capacityBytes = Math.max(0, Math.floor(options.cacheCapacityBytes));
		this.ttlMs = Math.max(0, Math.floor(options.ttlMs));
		this.now = options.now ?? Date.now;
		this.persistDebounceMs = Math.max(0, options.persistDebounceMs ?? 250);
		this.statsValue = emptyStats(this.now());
		this.load();
	}

	/** 启动时读取索引（文件缺失/损坏时从空状态开始） */
	private load(): void {
		let text: string;
		try {
			text = readFileSync(this.filePath, 'utf8');
		} catch {
			return;
		}
		let parsed: unknown;
		try {
			parsed = JSON.parse(text) as unknown;
		} catch {
			return;
		}
		if (!isRecord(parsed) || parsed.version !== PERSIST_VERSION) {
			return;
		}
		if (Array.isArray(parsed.entries)) {
			for (const raw of parsed.entries) {
				const entry = parseEntry(raw);
				if (entry && !this.expired(entry)) {
					this.entries.set(entry.hash, entry);
				}
			}
		}
		this.statsValue = parseStats(parsed.stats, this.now());
		this.statsValue.entries = this.entries.size;
		this.evict();
	}

	/** 是否已过期（TTL 按最近命中续期） */
	private expired(entry: BlobBrokerCacheEntry): boolean {
		return this.ttlMs > 0 && this.now() - entry.lastUsedAt > this.ttlMs;
	}

	/** 缓存查找（未命中返回 undefined；命中续期并计入统计） */
	lookup(hash: string, providerScope?: string): BlobBrokerCacheEntry | undefined {
		const entry = this.entries.get(hash);
		if (!entry) {
			return undefined;
		}
		if (this.expired(entry)) {
			this.entries.delete(hash);
			this.schedulePersist();
			return undefined;
		}
		if (
			entry.reference.source === 'provider-file' &&
			entry.providerScope !== undefined &&
			providerScope !== undefined &&
			entry.providerScope !== providerScope
		) {
			return undefined;
		}
		entry.lastUsedAt = this.now();
		const referenceBytes = entry.referenceBytes;
		this.statsValue.hits += 1;
		this.statsValue.inlineBytes += entry.inlineBytes;
		this.statsValue.referenceBytes += referenceBytes;
		this.statsValue.savedBytes += entry.inlineBytes - referenceBytes;
		this.sourceStats(entry.reference.source).hits += 1;
		this.sourceStats(entry.reference.source).inlineBytes += entry.inlineBytes;
		this.sourceStats(entry.reference.source).referenceBytes += referenceBytes;
		this.sourceStats(entry.reference.source).savedBytes +=
			entry.inlineBytes - referenceBytes;
		this.statsValue.updatedAt = this.now();
		this.schedulePersist();
		return entry;
	}

	/** 记录一次上传成功（写入缓存并计入统计） */
	record(entry: BlobBrokerCacheEntry): void {
		this.entries.set(entry.hash, entry);
		const referenceBytes = entry.referenceBytes;
		this.statsValue.uploads += 1;
		this.statsValue.inlineBytes += entry.inlineBytes;
		this.statsValue.referenceBytes += referenceBytes;
		this.statsValue.remoteBytes += entry.remoteBytes;
		this.statsValue.savedBytes += entry.inlineBytes - referenceBytes;
		const source = this.sourceStats(entry.reference.source);
		source.uploads += 1;
		source.inlineBytes += entry.inlineBytes;
		source.referenceBytes += referenceBytes;
		source.savedBytes += entry.inlineBytes - referenceBytes;
		this.statsValue.updatedAt = this.now();
		this.evict();
		this.schedulePersist();
	}

	/** 记录一次上传失败 */
	recordFailure(reason: string): void {
		this.statsValue.failures += 1;
		this.statsValue.failuresByReason[reason] =
			(this.statsValue.failuresByReason[reason] ?? 0) + 1;
		this.statsValue.updatedAt = this.now();
		this.schedulePersist();
	}

	/** 清空缓存（统计保留） */
	clear(): number {
		const count = this.entries.size;
		this.entries.clear();
		this.statsValue.entries = 0;
		this.statsValue.updatedAt = this.now();
		this.schedulePersist();
		return count;
	}

	/** 当前统计快照（缓存条目数取实时值） */
	stats(): BlobBrokerStatsSnapshot {
		return {
			...this.statsValue,
			entries: this.entries.size,
			failuresByReason: { ...this.statsValue.failuresByReason },
			bySource: Object.fromEntries(
				Object.entries(this.statsValue.bySource).map(([source, value]) => [
					source,
					{ ...value },
				]),
			),
		};
	}

	/** 获取或创建来源统计桶 */
	private sourceStats(source: string): BlobBrokerSourceStats {
		const existing = this.statsValue.bySource[source];
		if (existing) {
			return existing;
		}
		const created = emptySourceStats();
		this.statsValue.bySource[source] = created;
		return created;
	}

	/** 按容量上限淘汰最久未命中的条目 */
	private evict(): void {
		if (this.capacityBytes <= 0) {
			return;
		}
		let total = 0;
		for (const entry of this.entries.values()) {
			total += entry.inlineBytes;
		}
		if (total <= this.capacityBytes) {
			return;
		}
		const ordered = [...this.entries.values()].sort(
			(left, right) => left.lastUsedAt - right.lastUsedAt,
		);
		for (const entry of ordered) {
			if (total <= this.capacityBytes) {
				break;
			}
			this.entries.delete(entry.hash);
			total -= entry.inlineBytes;
		}
		this.statsValue.entries = this.entries.size;
	}

	/** 合并延迟写入 */
	private schedulePersist(): void {
		if (this.persistTimer) {
			return;
		}
		this.persistTimer = setTimeout(() => {
			this.persistTimer = null;
			void this.persistNow();
		}, this.persistDebounceMs);
		this.persistTimer.unref?.();
	}

	/** 立即落盘（串行化，失败静默保留内存态） */
	async flush(): Promise<void> {
		if (this.persistTimer) {
			clearTimeout(this.persistTimer);
			this.persistTimer = null;
		}
		await this.persistNow();
	}

	/** 串行写盘 */
	private persistNow(): Promise<void> {
		this.writeChain = this.writeChain
			.then(() => this.writeSnapshot())
			.catch(() => undefined);
		return this.writeChain;
	}

	/** 写索引快照（临时文件 + 原子改名） */
	private async writeSnapshot(): Promise<void> {
		const snapshot: PersistedIndex = {
			version: PERSIST_VERSION,
			entries: [...this.entries.values()],
			stats: { ...this.statsValue, entries: this.entries.size },
		};
		const directory = dirname(this.filePath);
		const temporary = `${this.filePath}.${process.pid}.tmp`;
		await mkdir(directory, { recursive: true });
		await writeFile(temporary, JSON.stringify(snapshot), 'utf8');
		await rename(temporary, this.filePath);
	}
}

/** 统计引用文本长度（供 broker 记录用量） */
export function referenceBytesOf(reference: BlobBrokerReference): number {
	return Buffer.byteLength(referenceTextForStats(reference), 'utf8');
}
