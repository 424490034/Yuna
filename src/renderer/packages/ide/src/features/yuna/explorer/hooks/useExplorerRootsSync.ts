/**
 * useExplorerRootsSync — 根清单同步与已加载目录重拉：
 * setRoots、根变化默认展开、exists 根懒加载、fsEpoch 全量 diff 重拉与恢复世代触发。
 */

import { useEffect, useRef } from 'react';
import { buildExpandedKey } from '../flattenRows';
import type { ExplorerModel } from '../explorerModel';
import type { TreeRestoreLoadStatus } from '../useTreeStateRestore';
import type { UseExplorerModelParams } from './useExplorerModelTypes';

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
	/** 树结构版本自增 */
	bumpVersion: () => void;
	/** 展开集合统一写入口 */
	applyExpanded: (updater: (prev: ReadonlySet<string>) => ReadonlySet<string>) => void;
	/** 触发恢复装载扫描 */
	bumpRestoreEpoch: () => void;
	/** 拉取目录并合入模型 */
	fetchDir: (rootKey: string, rel: string) => Promise<TreeRestoreLoadStatus>;
};

/**
 * 根清单同步 hook。
 * @param p 模型引用/参数快照/根签名/刷新世代与回调
 */
export function useExplorerRootsSync(p: UseExplorerRootsSyncParams): void {
	const { rootsSig, fsEpoch, applyExpanded, fetchDir, bumpVersion, bumpRestoreEpoch } = p;
	/** 参数快照（effect 只随内容签名重启，读取最新根清单） */
	const latestRef = useRef(p);
	latestRef.current = p;
	/** 根清单内容签名（上次消费值；仅内容变化时应用默认展开） */
	const rootsSigRef = useRef<string | null>(null);
	/** fsEpoch 上次消费值（变化检测基准） */
	const lastEpochRef = useRef(fsEpoch);

	// 根清单同步 + exists 根默认展开 + fsEpoch 变化重拉已加载目录
	useEffect(() => {
		const { modelRef, paramsRef } = latestRef.current;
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
			// fsEpoch 变化：重拉全部已加载目录（loadDir diff 复用同名同 kind 节点引用）
			if (fsEpoch !== lastEpochRef.current) {
				lastEpochRef.current = fsEpoch;
				for (const d of model.getLoadedDirs()) {
					if (cancelled) {
						return;
					}
					await fetchDir(d.rootKey, d.rel);
				}
			}
		})();
		return () => {
			cancelled = true;
		};
	}, [rootsSig, fsEpoch, applyExpanded, fetchDir, bumpVersion, bumpRestoreEpoch]);
}
