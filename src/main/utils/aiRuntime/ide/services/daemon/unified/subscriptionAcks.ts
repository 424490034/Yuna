/**
 * subscriptionAcks — 完成事件回执合并队列。
 *
 * 客户端收到完成事件后先本地累积，同一微任务内一次性提交回执，
 * 避免每条完成事件单独发起请求；重复标识按幂等处理。
 */

/** 单个归属者的待回执组 */
export interface AckGroup {
	owner: string;
	completionIds: string[];
}

/** 完成事件回执队列 */
export class CompletionAckQueue {
	readonly #pending = new Map<string, Set<string>>();

	/** 入队一条回执 */
	add(owner: string, completionId: string): void {
		const ids = this.#pending.get(owner) ?? new Set<string>();
		ids.add(completionId);
		this.#pending.set(owner, ids);
	}

	/** 是否有待回执项 */
	get size(): number {
		let total = 0;
		for (const ids of this.#pending.values()) total += ids.size;
		return total;
	}

	/** 取出全部待回执项，按归属者分组 */
	drain(): AckGroup[] | undefined {
		if (this.#pending.size === 0) return undefined;
		const groups: AckGroup[] = [];
		for (const [owner, ids] of this.#pending) {
			groups.push({ owner, completionIds: [...ids] });
		}
		this.#pending.clear();
		return groups;
	}

	/** 提交失败时恢复回执项，恢复顺序不影响幂等 */
	restore(groups: readonly AckGroup[]): void {
		for (const group of groups) {
			for (const completionId of group.completionIds) this.add(group.owner, completionId);
		}
	}

	/** 丢弃全部待回执项（客户端关闭时调用） */
	clear(): void {
		this.#pending.clear();
	}
}
