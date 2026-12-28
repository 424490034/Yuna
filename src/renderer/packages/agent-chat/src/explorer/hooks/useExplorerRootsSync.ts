/**
 * useExplorerRootsSync — 根清单同步与已加载目录重拉：
 * setRoots、根变化默认展开、exists 根懒加载、fsEpoch 全量 diff 重拉与恢复世代触发。
 */

import { useEffect, useRef } from 'react';
import { buildExpandedKey } from '../flattenRows';
import type { ExplorerModel } from '../explorerModel';
import type { TreeRestoreLoadStatus } from '../useTreeStateRestore';
import type { UseExplorerModelParams } from './useExplorerModelTypes';

/** fsEpoch 重拉并发上限（避免文件监听抖动时同时压满 nodeServer 请求） */
const EPOCH_REFRESH_CONCURRENCY = 4;

/** hook 参数 */
export type UseExplorerRootsSyncParams = {
	/** 多根模型引用 */
	modelRef: { current: ExplorerModel | null };
	/** 最新参数快照 */
	paramsRef: { current: UseExplorerModelParams };
	/** 根清单内容签名（仅在内容变化时应用默认展开） */
	rootsSig: string;
	/** 外部刷新信号 */
	fsEpoch: number;
	/**
	 * 定向刷新信号（文件监听 paths 精确刷新）：非 null 时仅重拉 targets 内的已加载目录，
	 * 不触碰全量 fsEpoch 通道；消费后置 null 由调用方经 onDirRefreshConsumed 通知。
	 */
	dirRefresh?: { targets: readonly { rootKey: string; rel: string }[] } | null;
	/** 定向刷新消费完成通知（消费即置 null，避免同目标重复重拉） */
	onDirRefreshConsumed?: () => void;
	/** 树结构版本自增 */
	bumpVersion: () => void;
	/** 展开集合统一写入口 */
	applyExpanded: (updater: (prev: ReadonlySet<string>) => ReadonlySet<string>) => void;
	/** 触发恢复装载扫描 */
	bumpRestoreEpoch: () => void;
	/** 拉取目录并合入模型 */
	fetchDir: (rootKey: string, rel: string) => Promise<TreeRestoreLoadStatus>;
};

/** 重拉目标目录（rootKey + rel） */
type RefreshTarget = { rootKey: string; rel: string };

/**
 * 限流执行目录重拉队列（每完成一个再领下一个；清理后停止领取）。
 * @param targets 待重拉目录清单
 * @param fetchDir 目录拉取函数
 * @param isCancelled 是否已取消
 */
async function refreshTargetsBounded(
	targets: readonly RefreshTarget[],
	fetchDir: (rootKey: string, rel: string) => Promise<TreeRestoreLoadStatus>,
	isCancelled: () => boolean,
): Promise<void> {
	/** 下一个待领取下标 */
	let cursor = 0;
	/** 单个并发工作协程 */
	const worker = async (): Promise<void> => {
		while (cursor < targets.length) {
			if (isCancelled()) {
				return;
			}
			const target = targets[cursor];
			cursor += 1;
			if (!target) {
				return;
			}
			await fetchDir(target.rootKey, target.rel);
		}
	};
	await Promise.all(
		Array.from({ length: Math.min(EPOCH_REFRESH_CONCURRENCY, targets.length) }, () => worker()),
	);
}

/**
 * 根清单同步 hook。
 * @param p 模型引用/参数快照/根签名/刷新世代与回调
 */
export function useExplorerRootsSync(p: UseExplorerRootsSyncParams): void {
	const { rootsSig, fsEpoch } = p;
	/** 参数快照（effect 只随内容签名重启，读取最新根清单） */
	const latestRef = useRef(p);
	latestRef.current = p;
	/** 根清单内容签名（上次消费值；仅内容变化时应用默认展开） */
	const rootsSigRef = useRef<string | null>(null);
	/** fsEpoch 上次消费值（变化检测基准） */
	const lastEpochRef = useRef(fsEpoch);

	// 根清单同步 + exists 根默认展开 + 根目录懒加载 + 恢复世代触发
	useEffect(() => {
		const { modelRef, paramsRef, applyExpanded, fetchDir, bumpVersion, bumpRestoreEpoch } = latestRef.current;
		const model = modelRef.current;
		if (!model) {
			return;
		}
		/** 竞态标记（清理函数置位） */
		let cancelled = false;
		/** 根规格快照（读最新参数，effect 只随内容签名重启） */
		const rootSpecs = paramsRef.current.roots ?? [];
		// 同步根清单（同名根保留加载状态）
		model.setRoots(rootSpecs.map((r) => ({ rootKey: r.rootKey, label: r.label })));
		/** 根清单是否真实变化（首挂载恒 true） */
		const rootsChanged = rootsSig !== rootsSigRef.current;
		rootsSigRef.current = rootsSig;
		if (rootsChanged) {
			// info 根清单变化即重算行：新增根先出根行，移除根立即清理（不能只依赖后续目录拉取的 bump）
			bumpVersion();
			// info 单根工作区是否自动展开由 explorer.expandSingleFolderWorkspaces 决定；多根沿用原行为
			const expandRoots = rootSpecs.length > 1 ? true : paramsRef.current.expandSingleFolderWorkspaces !== false;
			applyExpanded((prev) => {
				/** 是否有新增展开 */
				let changed = false;
				/** 合并集合 */
				const next = new Set(prev);
				rootSpecs.forEach((r) => {
					/** 根目录自身的展开键 */
					const rootExpandedKey = buildExpandedKey(r.rootKey, '');
					if (r.exists && expandRoots && !next.has(rootExpandedKey)) {
						next.add(rootExpandedKey);
						changed = true;
					}
				});
				return changed ? next : prev;
			});
		}
		void (async () => {
			// 挂载/根清单变化：拉取 exists 且未加载的根
			for (const r of rootSpecs) {
				if (cancelled) {
					return;
				}
				if (!r.exists) {
					continue;
				}
				const node = model.getNode(r.rootKey, '');
				if (node && !node.loaded) {
					await fetchDir(r.rootKey, '');
				}
			}
			// 根清单变化且根目录已就绪：触发展开态恢复加载器补齐持久化展开目录的子项
			// info 仅在根清单真实变化时 bump：避免每次渲染的新数组引用触发无休止重跑
			if (rootsChanged && !cancelled) {
				bumpRestoreEpoch();
			}
		})();
		return () => {
			cancelled = true;
		};
	}, [rootsSig]);

	// fsEpoch 变化：重拉全部已加载目录与未加载根（限流、合并同目录在途请求、过期代次停止领取）
	useEffect(() => {
		if (fsEpoch === lastEpochRef.current) {
			return;
		}
		lastEpochRef.current = fsEpoch;
		const { modelRef, paramsRef, fetchDir } = latestRef.current;
		const model = modelRef.current;
		if (!model) {
			return;
		}
		/** 竞态标记（新 epoch 到来后旧轮停止继续领取目录） */
		let cancelled = false;
		/** 重拉目标去重表（已加载目录优先，其次未加载的 exists 根） */
		const seen = new Set<string>();
		/** 重拉目标清单 */
		const targets: RefreshTarget[] = [];
		for (const dir of model.getLoadedDirs()) {
			const key = `${dir.rootKey}\u0000${dir.rel}`;
			if (!seen.has(key)) {
				seen.add(key);
				targets.push(dir);
			}
		}
		for (const root of paramsRef.current.roots ?? []) {
			if (!root.exists || seen.has(`${root.rootKey}\u0000`)) {
				continue;
			}
			const node = model.getNode(root.rootKey, '');
			if (node && !node.loaded) {
				seen.add(`${root.rootKey}\u0000`);
				targets.push({ rootKey: root.rootKey, rel: '' });
			}
		}
		void refreshTargetsBounded(targets, fetchDir, () => cancelled);
		return () => {
			cancelled = true;
		};
	}, [fsEpoch]);

	// 定向刷新信号：仅重拉 targets 内的已加载目录（未加载目录跳过，保持懒加载语义）
	// info 消费即回调置空（信号对象引用恒变，靠回调清空避免同目标重复重拉）
	useEffect(() => {
		const signal = p.dirRefresh;
		if (!signal) {
			return;
		}
		const { modelRef, fetchDir, onDirRefreshConsumed } = latestRef.current;
		const model = modelRef.current;
		if (!model) {
			onDirRefreshConsumed?.();
			return;
		}
		/** 竞态标记（卸载后停止领取） */
		let cancelled = false;
		/** 与全量通道一致的目标清单（仅保留模型内已加载目录） */
		const targets: RefreshTarget[] = [];
		for (const t of signal.targets) {
			const node = model.getNode(t.rootKey, t.rel);
			if (node && node.kind === 'dir' && node.loaded) {
				targets.push({ rootKey: t.rootKey, rel: t.rel });
			}
		}
		if (targets.length > 0) {
			void refreshTargetsBounded(targets, fetchDir, () => cancelled);
		}
		// info 有效信号（非空 targets）才回调消费完成；空信号不回调，避免置空接力回环
		if (signal.targets.length > 0) {
			onDirRefreshConsumed?.();
		}
		return () => {
			cancelled = true;
		};
	}, [p.dirRefresh]);
}
