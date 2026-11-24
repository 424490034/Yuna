/**
 * lspStampCache — 基于 mtime+size 指纹的有界缓存。
 *
 * 用于避免重复扫描目录或重复全文读取：命中要求指纹完全一致，文件变化即失效；
 * 读取失败不写入缓存，保证下一次仍可重试。容量按 LRU 淘汰，避免无限增长。
 */
import fs from 'node:fs/promises';

/** 文件/目录指纹（mtime + size） */
export interface LspFileStamp {
	/** 最后修改时间（毫秒） */
	mtimeMs: number;
	/** 大小（字节） */
	size: number;
}

/** 读取文件或目录指纹（失败返回 null，不抛错） */
export async function readFileStamp(target: string): Promise<LspFileStamp | null> {
	try {
		const stat = await fs.stat(target);
		return { mtimeMs: stat.mtimeMs, size: stat.size };
	} catch {
		return null;
	}
}

/** 指纹比较键（null 表示不可用） */
export function stampKeyOf(stamp: LspFileStamp | null): string {
	return stamp ? `${stamp.mtimeMs}:${stamp.size}` : '';
}

/** 有界 LRU 指纹缓存 */
export class LspStampCache<T> {
	/** 最大条目数 */
	private readonly maxEntries: number;
	/** 键 → 指纹与值（Map 迭代顺序即 LRU 顺序） */
	private readonly entries = new Map<string, { fingerprint: string; value: T }>();

	constructor(maxEntries = 256) {
		this.maxEntries = Math.max(1, Math.floor(maxEntries));
	}

	/** 命中且指纹一致时返回缓存值；指纹不一致的旧条目立即淘汰 */
	get(key: string, fingerprint: string): T | undefined {
		const entry = this.entries.get(key);
		if (!entry) {
			return undefined;
		}
		if (entry.fingerprint !== fingerprint) {
			this.entries.delete(key);
			return undefined;
		}
		// info 命中后移到末尾，维持最近使用顺序
		this.entries.delete(key);
		this.entries.set(key, entry);
		return entry.value;
	}

	/** 写入缓存并按 LRU 淘汰超限条目 */
	set(key: string, fingerprint: string, value: T): void {
		if (this.entries.has(key)) {
			this.entries.delete(key);
		}
		this.entries.set(key, { fingerprint, value });
		while (this.entries.size > this.maxEntries) {
			const oldest = this.entries.keys().next().value;
			if (oldest === undefined) {
				break;
			}
			this.entries.delete(oldest);
		}
	}

	/** 删除单个键（读取失败后调用，确保可重试） */
	delete(key: string): void {
		this.entries.delete(key);
	}

	/** 清空全部缓存 */
	clear(): void {
		this.entries.clear();
	}

	/** 当前条目数（测试与容量观测用） */
	size(): number {
		return this.entries.size;
	}
}
