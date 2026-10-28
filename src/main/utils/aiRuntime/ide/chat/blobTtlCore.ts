/**
 * blobTtlCore — 引用内容 TTL 服务窗口（WS-AB AB3）。
 *
 * 语义：blob 在最后一次活跃引用后按 TTL 保留，过期清扫删除；
 * 活跃引用（发送路径取回/持久化登记）经 touch 续期。
 * 时间基准采用 blob 文件 mtime：续期即刷新 mtime，进程重启后窗口语义不变。
 */

import { BlobRegistry } from './blobRegistryCore';

/** 缺省 TTL 毫秒数（7 天，与启用判定缺省 ttlHours 一致） */
export const DEFAULT_BLOB_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** TTL 服务构造入参 */
export interface BlobTtlServiceOptions {
	/** 目标 blob 存储 */
	registry: BlobRegistry;
	/** 保留窗口毫秒数 */
	ttlMs: number;
	/** 时间基准（注入后可测试确定性；缺省系统时间） */
	now?: () => number;
}

/** 清扫报告 */
export interface BlobSweepReport {
	/** 扫描到的 blob 总数 */
	scanned: number;
	/** 成功删除数 */
	deleted: number;
	/** 删除失败数（不中断清扫） */
	failed: number;
}

/**
 * TTL 服务窗口：按 blob 文件 mtime 判定过期，活跃引用续期。
 * 判定与删除分离：expireDue 纯判定（供预检与测试），sweep 执行删除。
 */
export class BlobTtlService {
	private readonly registry: BlobRegistry;
	private readonly ttlMs: number;
	private readonly now: () => number;

	constructor(options: BlobTtlServiceOptions) {
		this.registry = options.registry;
		this.ttlMs = options.ttlMs;
		this.now = options.now ?? Date.now;
	}

	/**
	 * 活跃引用续期：把 blob 文件 mtime 刷新为服务当前时刻。
	 * @param hash 单个或多个内容哈希
	 */
	touch(hash: string | readonly string[]): void {
		if (typeof hash !== 'string') {
			for (const item of hash) {
				this.registry.touchAt(item, this.now());
			}
			return;
		}
		this.registry.touchAt(hash, this.now());
	}

	/**
	 * 过期判定：mtime 距当前时刻超过 TTL 的哈希清单（不删除）。
	 * @returns 过期哈希数组
	 */
	expireDue(): string[] {
		const current = this.now();
		const due: string[] = [];
		for (const hash of this.registry.listHashes()) {
			const mtime = this.registry.mtimeOf(hash);
			if (mtime !== null && current - mtime > this.ttlMs) {
				due.push(hash);
			}
		}
		return due;
	}

	/**
	 * 过期清扫：删除全部过期 blob（删除失败计入 failed，不中断）。
	 * @returns 清扫报告（扫描/删除/失败计数）
	 */
	sweep(): BlobSweepReport {
		const due = this.expireDue();
		let deleted = 0;
		let failed = 0;
		for (const hash of due) {
			try {
				this.registry.delete(hash);
				deleted += 1;
			} catch {
				failed += 1;
			}
		}
		return { scanned: due.length, deleted, failed };
	}
}
