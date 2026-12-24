/**
 * useTreeStateRestore — 展开态恢复后的子目录补加载。
 *
 * 挂载或切换工作区时，持久化展开键只恢复「展开标记」，模型本身仍是空壳；
 * 本 hook 在根目录加载完成后，从恢复键中筛出父链已加载且自身未加载的目录，
 * 按路径深度先父后子、有界并发补拉子列表；加载返回 not-found 的键视为陈旧并移除。
 * 工作区标识变化时取消未完成的补加载轮次。
 */

import { useEffect, useRef } from 'react';
import { parseExpandedKey, type ParsedExpandedKey } from './flattenRows';

/** 恢复加载结果状态（skipped=节点缺失/非目录/已加载，无需请求） */
export type TreeRestoreLoadStatus = 'loaded' | 'skipped' | 'not-found' | 'failed';

/** 展开键解析结果（与扁平化层共用同一解析实现） */
export type ResolvedExpandedKey = ParsedExpandedKey;

/** 同深度补加载最大并发数 */
export const TREE_RESTORE_CONCURRENCY = 4;

/** hook 参数 */
export type UseTreeStateRestoreParams = {
	/** 当前工作区持久化标识（变化即取消旧轮次） */
	workspaceKey: string;
	/** 恢复触发世代（0=根目录尚未加载，等待首次信号） */
	restoreEpoch: number;
	/** 展开集合读取器（轮次开始时读取镜像最新值，避开同批 effect 的状态回写时序） */
	getExpanded: () => ReadonlySet<string>;
	/** 当前根键清单（解析复合键用；根键可能含冒号） */
	rootKeys: readonly string[];
	/** 确保目录已加载并返回结果状态 */
	ensureDirLoadedStatus: (rootKey: string, rel: string) => Promise<TreeRestoreLoadStatus>;
	/** 移除陈旧展开键（加载返回 not-found 时调用） */
	onPruneKey: (key: string) => void;
	/** 恢复窗口进入（开启 bump 去抖；可选，缺省不去抖保持旧行为） */
	beginRestoreWindow?: () => void;
	/** 恢复窗口结束（冲刷去抖的 bump；与 beginRestoreWindow 成对） */
	endRestoreWindow?: () => void;
};

/**
 * 解析展开键为根键与相对路径。
 * 根键本身可能含冒号（如盘符路径），因此按「最长匹配根键」切分，不能取第一个冒号。
 * @param key 展开键（rootKey:rel）
 * @param rootKeys 当前根键清单
 * @returns 解析结果；无匹配根键返回 null（文件嵌套标记键等跳过）
 */
export function resolveExpandedKey(key: string, rootKeys: readonly string[]): ResolvedExpandedKey | null {
	return parseExpandedKey(key, rootKeys);
}

/** 相对路径深度（根 '' 为 0，'a' 为 1，'a/b' 为 2） */
export function relDepthOf(rel: string): number {
	return rel === '' ? 0 : rel.split('/').filter(Boolean).length;
}

/**
 * 有界并发执行任务列表。
 * @param items 任务项
 * @param limit 并发上限
 * @param task 单项任务
 */
async function runWithConcurrency<T>(
	items: readonly T[],
	limit: number,
	task: (item: T) => Promise<void>,
): Promise<void> {
	/** 下一个待取任务下标（多 worker 共享） */
	let cursor = 0;
	/** 单个 worker：循环取任务直到取完 */
	const worker = async (): Promise<void> => {
		while (cursor < items.length) {
			const current = items[cursor];
			cursor += 1;
			await task(current);
		}
	};
	/** 并发度上限（不超过任务总数） */
	const size = Math.min(limit, items.length);
	await Promise.all(Array.from({ length: size }, () => worker()));
}

/**
 * 展开态恢复加载器。
 * @param p 参数（工作区标识/触发世代/展开集合/根键清单/加载与清理回调）
 */
export function useTreeStateRestore(p: UseTreeStateRestoreParams): void {
	/** 参数快照（effect 只随工作区与世代重启，读取最新展开集合） */
	const paramsRef = useRef(p);
	paramsRef.current = p;
	/** 已在途的展开键 → 加载任务（跨轮次去重，并让更深层等待浅层在途完成） */
	const inFlightRef = useRef<Map<string, Promise<void>>>(new Map());

	useEffect(() => {
		// 首帧根目录尚未加载，等待根加载完成后的世代信号
		if (p.restoreEpoch <= 0) {
			return;
		}
		const { getExpanded, rootKeys, ensureDirLoadedStatus, onPruneKey } = paramsRef.current;
		const expanded = getExpanded();
		/** 轮次取消标记（工作区切换/卸载） */
		let cancelled = false;
		/** 深度 → 待补加载键（同层并行，层间串行保证先父后子） */
		const buckets = new Map<number, ResolvedExpandedKey[]>();
		for (const key of expanded) {
			const resolved = resolveExpandedKey(key, rootKeys);
			// 根目录由主流程加载；无法解析的键（文件嵌套折叠标记等）不参与
			if (!resolved || resolved.rel === '') {
				continue;
			}
			/** 当前键深度 */
			const depth = relDepthOf(resolved.rel);
			const list = buckets.get(depth);
			if (list) {
				list.push(resolved);
			} else {
				buckets.set(depth, [resolved]);
			}
		}
		void (async () => {
			// info 恢复窗口开启：恢复期内逐目录 bump 由加载器去抖合并（首开风暴削峰）
			paramsRef.current.beginRestoreWindow?.();
			/** 由浅到深的层序 */
			const depths = [...buckets.keys()].sort((a, b) => a - b);
			for (const depth of depths) {
				if (cancelled) {
					return;
				}
				const batch = buckets.get(depth) ?? [];
				await runWithConcurrency(batch, TREE_RESTORE_CONCURRENCY, async (item) => {
					/** 在途任务表 */
					const inFlight = inFlightRef.current;
					/** 同键已在加载：等待其完成再继续，避免跳过在途祖先直接加载更深层 */
					const existing = inFlight.get(item.key);
					if (existing) {
						await existing;
						return;
					}
					/** 本次加载任务 */
					const task = (async () => {
						/** 单键加载结果 */
						const status = await ensureDirLoadedStatus(item.rootKey, item.rel);
						// 目录已不存在：移除陈旧展开键，避免恢复出空展开节点
						if (status === 'not-found' && !cancelled) {
							onPruneKey(item.key);
						}
					})();
					inFlight.set(item.key, task);
					try {
						await task;
					} finally {
						inFlight.delete(item.key);
					}
				});
				// info 每层结束让出一次事件循环：给去抖 bump 留出调度机会，保证树逐层可见
				await new Promise<void>((resolve) => setTimeout(resolve, 0));
			}
			// info 恢复完成：关闭窗口并冲刷最终 bump
			paramsRef.current.endRestoreWindow?.();
		})();
		return () => {
			cancelled = true;
			// info 取消路径同样关闭窗口，防止计数泄漏导致后续 bump 永久去抖
			paramsRef.current.endRestoreWindow?.();
		};
	}, [p.workspaceKey, p.restoreEpoch]);
}
