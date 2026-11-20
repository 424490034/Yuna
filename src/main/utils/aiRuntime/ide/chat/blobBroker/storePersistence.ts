/**
 * blobBroker/storePersistence — 索引文件的合并延迟写入。
 *
 * 职责：把条目与统计快照串行落盘（临时文件 + 原子改名），
 * 写入失败静默保留内存态；与缓存查找/统计更新生命周期分离。
 */

import { mkdir, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { BlobBrokerStatsSnapshot } from './types';
import { PERSIST_VERSION, type PersistedIndex } from './storeSnapshot';

/** 落盘快照来源（由存储层实时提供） */
export interface BlobBrokerPersistenceSnapshot {
	/** 当前条目清单 */
	entries: PersistedIndex['entries'];
	/** 当前统计快照 */
	stats: BlobBrokerStatsSnapshot;
}

/** 索引文件合并写入器 */
export class BlobBrokerPersistence {
	private readonly filePath: string;
	private readonly debounceMs: number;
	private readonly readSnapshot: () => BlobBrokerPersistenceSnapshot;
	private timer: ReturnType<typeof setTimeout> | null = null;
	private writeChain: Promise<void> = Promise.resolve();

	constructor(
		filePath: string,
		debounceMs: number,
		readSnapshot: () => BlobBrokerPersistenceSnapshot,
	) {
		this.filePath = filePath;
		this.debounceMs = debounceMs;
		this.readSnapshot = readSnapshot;
	}

	/** 合并延迟写入（已有待写任务时不重复排期） */
	schedule(): void {
		if (this.timer) {
			return;
		}
		this.timer = setTimeout(() => {
			this.timer = null;
			void this.persistNow();
		}, this.debounceMs);
		this.timer.unref?.();
	}

	/** 立即落盘并等待完成 */
	async flush(): Promise<void> {
		if (this.timer) {
			clearTimeout(this.timer);
			this.timer = null;
		}
		await this.persistNow();
	}

	/** 串行写盘（失败静默） */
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
			...this.readSnapshot(),
		};
		const directory = dirname(this.filePath);
		const temporary = `${this.filePath}.${process.pid}.tmp`;
		await mkdir(directory, { recursive: true });
		await writeFile(temporary, JSON.stringify(snapshot), 'utf8');
		await rename(temporary, this.filePath);
	}
}
